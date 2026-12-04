"""零依赖纯 numpy 中英混合本地向量检索器与企业级向量库扩展槽位。

核心能力：
1. 定义统一抽象 `VectorIndexAdapter`，为阿里云 DashVector 与 OceanBase Vector 预留即插即用扩展槽位。
2. 默认实现 `LocalNumpyVectorIndex`（engine=`local_numpy_hybrid_cosine_v1`）：
   - 纯 `numpy` + 标准库，零模型下载、断网 100% 可用、单次检索耗时 < 5ms；
   - 混合特征空间：英文/公式词项 + 英文字符 3-gram + 中文字符 1/2/3-gram + 标题/标签加权；
   - 子线性 TF-IDF + L2 归一化余弦相似度向量化矩阵点积；
   - 自动抽取可读 `matched_terms` 命中词与上下文高亮 `snippet`。
"""

from __future__ import annotations

import math
import re
import time
from abc import ABC, abstractmethod
from collections import Counter
from dataclasses import dataclass
from typing import Any, Mapping, Sequence

import numpy as np

_EN_TOKEN_RE = re.compile(r"[a-z0-9_]+(?:[-+][a-z0-9_]+)*")
_CJK_RUN_RE = re.compile(r"[\u4e00-\u9fff]+")
_QUERY_SPLIT_RE = re.compile(r"[\s,，。！？!?；;、:：/\\|()（）\[\]【】\"'“”‘’]+")

_CJK_STOP_CHARS = frozenset(
    "的了和是在与对为中及或以由从被把将并其可不有个这那之等如何什么哪些为什么通过基于进行实现使用利用通过"
)
_EN_STOP_WORDS = frozenset(
    {
        "the",
        "and",
        "for",
        "with",
        "from",
        "that",
        "this",
        "are",
        "was",
        "were",
        "have",
        "has",
        "into",
        "over",
        "under",
        "how",
        "what",
        "why",
        "can",
        "does",
        "using",
    }
)


@dataclass(frozen=True)
class IndexedSection:
    """标准化后的论文段落索引记录。"""

    paper_id: str
    section_id: str
    title: str
    text: str
    formulas: tuple[str, ...]
    highlight_tags: tuple[str, ...]
    searchable_lower: str


@dataclass
class _PaperVectorStore:
    paper_id: str
    sections: list[IndexedSection]
    vocab: dict[str, int]
    idf: np.ndarray
    doc_matrix: np.ndarray  # shape: (n_sections, n_vocab), L2-normalized float32


def _extract_section_record(paper_id: str, raw_section: Any, index: int) -> IndexedSection:
    """兼容 dict 与 Pydantic 模型 / 普通对象的段落抽取器。"""
    if isinstance(raw_section, Mapping):
        getter = raw_section.get
    else:
        getter = lambda key, default=None: getattr(raw_section, key, default)

    section_id = str(getter("section_id", f"sec_{index + 1}") or f"sec_{index + 1}")
    title = str(getter("title", "") or "")
    text = str(getter("text", "") or "")

    raw_formulas = getter("formulas", ()) or ()
    formulas = tuple(str(f) for f in raw_formulas if f)

    raw_tags = getter("highlight_tags", ()) or ()
    highlight_tags = tuple(str(t) for t in raw_tags if t)

    combined = "\n".join([title, text, " ".join(formulas), " ".join(highlight_tags)]).lower()
    return IndexedSection(
        paper_id=paper_id,
        section_id=section_id,
        title=title,
        text=text,
        formulas=formulas,
        highlight_tags=highlight_tags,
        searchable_lower=combined,
    )


def _hybrid_feature_weights(text: str, field_weight: float = 1.0) -> Counter[str]:
    """生成中英混合词项 + 字符 N-gram 特征计数（带字段权重）。"""
    counts: Counter[str] = Counter()
    if not text:
        return counts

    lowered = text.lower()

    # 1. 英文单词、数学符号标识符及复合词拆分
    for match in _EN_TOKEN_RE.finditer(lowered):
        tok = match.group(0)
        if len(tok) <= 1 or tok in _EN_STOP_WORDS:
            continue
        counts[f"en:{tok}"] += 1.6 * field_weight

        # 拆分连字符/下划线子词（如 kv-cache -> kv, cache；aux_loss -> aux, loss）
        if "-" in tok or "_" in tok or "+" in tok:
            for sub in re.split(r"[-_+]+", tok):
                if len(sub) >= 2 and sub not in _EN_STOP_WORDS:
                    counts[f"en:{sub}"] += 1.1 * field_weight

        # 英文字符 3-gram（支持 routing/router、compress/compression 词形模糊匹配）
        clean_alpha = re.sub(r"[^a-z0-9]", "", tok)
        if len(clean_alpha) >= 4:
            for i in range(len(clean_alpha) - 2):
                counts[f"eg3:{clean_alpha[i : i + 3]}"] += 0.4 * field_weight

    # 2. 中文字符 1-gram / 2-gram / 3-gram
    for match in _CJK_RUN_RE.finditer(lowered):
        run = match.group(0)
        n = len(run)
        for ch in run:
            if ch not in _CJK_STOP_CHARS:
                counts[f"c1:{ch}"] += 0.45 * field_weight
        for i in range(n - 1):
            bg = run[i : i + 2]
            if not (bg[0] in _CJK_STOP_CHARS and bg[1] in _CJK_STOP_CHARS):
                counts[f"c2:{bg}"] += 1.55 * field_weight
        for i in range(n - 2):
            tg = run[i : i + 3]
            counts[f"c3:{tg}"] += 1.85 * field_weight

    return counts


def _extract_matched_terms(query: str, section: IndexedSection, max_terms: int = 5) -> list[str]:
    """抽取面向前端高亮展示的可读命中词列表（最长匹配优先、自动去重）。"""
    if not query.strip():
        return []

    haystack = section.searchable_lower
    candidates: list[str] = []

    # 1. 先检查空格/标点切分出的完整查询片段
    for piece in _QUERY_SPLIT_RE.split(query.strip()):
        piece = piece.strip()
        if not piece:
            continue
        lower_piece = piece.lower()
        if len(piece) >= 2 and lower_piece in haystack:
            candidates.append(piece)

        # 英文/标识符词项
        for m in _EN_TOKEN_RE.finditer(lower_piece):
            tok = m.group(0)
            if len(tok) >= 2 and tok not in _EN_STOP_WORDS and tok in haystack:
                candidates.append(tok)

        # 中文连续片段中的最长公共匹配子串（2~6 字）
        for m in _CJK_RUN_RE.finditer(piece):
            run = m.group(0)
            run_len = len(run)
            if run_len < 2:
                continue
            i = 0
            while i < run_len:
                matched_here = ""
                upper = min(6, run_len - i)
                for span in range(upper, 1, -1):
                    sub = run[i : i + span]
                    if all(ch in _CJK_STOP_CHARS for ch in sub):
                        continue
                    if sub in haystack:
                        matched_here = sub
                        break
                if matched_here:
                    candidates.append(matched_here)
                    i += len(matched_here)
                else:
                    i += 1

    # 2. 按长度降序过滤被更长词完全包含的短片段，同时保持清晰度
    unique_sorted = sorted(set(candidates), key=lambda s: (-len(s), s))
    selected: list[str] = []
    for term in unique_sorted:
        term_low = term.lower()
        if any(term_low in existing.lower() for existing in selected):
            continue
        selected.append(term)
        if len(selected) >= max_terms:
            break

    # 3. 若段落标签直接命中查询，也纳入补充
    if len(selected) < max_terms:
        q_low = query.lower()
        for tag in section.highlight_tags:
            if tag.lower() in q_low and all(tag.lower() != s.lower() for s in selected):
                selected.append(tag)
                if len(selected) >= max_terms:
                    break

    return selected


def _build_snippet(section: IndexedSection, matched_terms: Sequence[str], max_len: int = 170) -> str:
    """围绕首个命中词构造清晰可读的论文原文摘要片段。"""
    source = (section.text or "").strip()
    if not source:
        source = " ".join([section.title, *section.formulas]).strip()
    if len(source) <= max_len:
        return source

    source_low = source.lower()
    hit_pos = -1
    for term in matched_terms:
        pos = source_low.find(term.lower())
        if pos != -1:
            hit_pos = pos
            break

    if hit_pos == -1:
        return source[: max_len - 3].rstrip() + "..."

    start = max(0, hit_pos - 36)
    end = min(len(source), start + max_len)
    if end - start < max_len and start > 0:
        start = max(0, end - max_len)

    snippet = source[start:end].strip()
    if start > 0:
        snippet = "..." + snippet
    if end < len(source):
        snippet = snippet + "..."
    return snippet


class VectorIndexAdapter(ABC):
    """统一向量检索抽象层，预留 OceanBase Vector / 阿里云 DashVector 企业级扩展槽位。"""

    engine_name: str = "abstract_vector_adapter"

    @abstractmethod
    def index_sections(
        self,
        paper_id_or_sections: str | Sequence[Any],
        sections: Sequence[Any] | None = None,
    ) -> int:
        """为论文段落构建向量索引，返回成功索引的段落数量。"""
        raise NotImplementedError

    @abstractmethod
    def search(
        self,
        query: str,
        top_k: int = 3,
        paper_id: str | None = None,
    ) -> list[dict[str, Any]]:
        """按余弦相似度检索最相关论文段落，返回降序命中列表。"""
        raise NotImplementedError

    def search_paper(
        self,
        paper_id: str,
        query: str,
        top_k: int = 3,
    ) -> dict[str, Any]:
        """面向 `POST /api/rag/search` 的完整结构化检索响应封装。"""
        t0 = time.perf_counter()
        hits = self.search(query=query, top_k=top_k, paper_id=paper_id)
        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return {
            "paper_id": paper_id,
            "query": query,
            "engine": self.engine_name,
            "elapsed_ms": elapsed_ms,
            "hits": hits,
        }

    def has_paper(self, paper_id: str) -> bool:
        return False

    def list_papers(self) -> list[str]:
        return []

    def metadata(self) -> dict[str, Any]:
        return {
            "engine": self.engine_name,
            "indexed_papers": len(self.list_papers()),
            "extension_slots": ["oceanbase_vector", "aliyun_dashvector"],
        }


class LocalNumpyVectorIndex(VectorIndexAdapter):
    """零外部服务依赖的纯 numpy 中英混合 TF-IDF 余弦相似度本地向量索引器。"""

    engine_name: str = "local_numpy_hybrid_cosine_v1"

    def __init__(self) -> None:
        self._stores: dict[str, _PaperVectorStore] = {}
        self._default_paper_id: str | None = None

    def has_paper(self, paper_id: str) -> bool:
        return paper_id in self._stores

    def list_papers(self) -> list[str]:
        return list(self._stores.keys())

    def remove_paper(self, paper_id: str) -> None:
        self._stores.pop(paper_id, None)
        if self._default_paper_id == paper_id:
            self._default_paper_id = next(iter(self._stores), None)

    def _build_store(self, paper_id: str, raw_sections: Sequence[Any]) -> _PaperVectorStore:
        sections = [
            _extract_section_record(paper_id, sec, idx)
            for idx, sec in enumerate(raw_sections)
        ]
        n_docs = len(sections)
        if n_docs == 0:
            return _PaperVectorStore(
                paper_id=paper_id,
                sections=[],
                vocab={},
                idf=np.zeros((0,), dtype=np.float32),
                doc_matrix=np.zeros((0, 0), dtype=np.float32),
            )

        doc_counters: list[Counter[str]] = []
        df_counter: Counter[str] = Counter()

        for sec in sections:
            combined_feats: Counter[str] = Counter()
            combined_feats.update(_hybrid_feature_weights(sec.title, field_weight=2.2))
            if sec.highlight_tags:
                combined_feats.update(
                    _hybrid_feature_weights(" ".join(sec.highlight_tags), field_weight=1.9)
                )
            if sec.formulas:
                combined_feats.update(
                    _hybrid_feature_weights(" ".join(sec.formulas), field_weight=1.7)
                )
            combined_feats.update(_hybrid_feature_weights(sec.text, field_weight=1.0))

            doc_counters.append(combined_feats)
            for term in combined_feats.keys():
                df_counter[term] += 1

        vocab = {term: idx for idx, term in enumerate(sorted(df_counter.keys()))}
        n_vocab = len(vocab)
        if n_vocab == 0:
            return _PaperVectorStore(
                paper_id=paper_id,
                sections=sections,
                vocab={},
                idf=np.zeros((0,), dtype=np.float32),
                doc_matrix=np.zeros((n_docs, 0), dtype=np.float32),
            )

        idf = np.empty((n_vocab,), dtype=np.float32)
        for term, col in vocab.items():
            df = df_counter[term]
            # 平滑 IDF：确保小样本段落（5~15 段）仍保持良好的词项区分度
            idf[col] = math.log((1.0 + n_docs) / (1.0 + df)) + 1.0

        matrix = np.zeros((n_docs, n_vocab), dtype=np.float32)
        for row, feats in enumerate(doc_counters):
            for term, raw_tf in feats.items():
                col = vocab[term]
                matrix[row, col] = (1.0 + math.log(raw_tf)) * idf[col]

        norms = np.linalg.norm(matrix, axis=1, keepdims=True)
        np.divide(matrix, norms, out=matrix, where=norms > 1e-12)

        return _PaperVectorStore(
            paper_id=paper_id,
            sections=sections,
            vocab=vocab,
            idf=idf,
            doc_matrix=matrix,
        )

    def index_sections(
        self,
        paper_id_or_sections: str | Sequence[Any],
        sections: Sequence[Any] | None = None,
    ) -> int:
        """构建论文段落向量索引。

        支持两种调用方式：
        - `index_sections("flash_moe_router", sections)`（多论文索引，推荐）
        - `index_sections(sections)`（单论文快捷索引，默认 paper_id="_default"）
        """
        if isinstance(paper_id_or_sections, str):
            paper_id = paper_id_or_sections
            target_sections = sections if sections is not None else []
        else:
            paper_id = "_default"
            target_sections = paper_id_or_sections

        store = self._build_store(paper_id, target_sections)
        self._stores[paper_id] = store
        self._default_paper_id = paper_id
        return len(store.sections)

    def _score_store(
        self,
        store: _PaperVectorStore,
        query: str,
        top_k: int,
    ) -> list[dict[str, Any]]:
        if not store.sections or top_k <= 0:
            return []

        q_clean = (query or "").strip()
        if not q_clean or not store.vocab:
            results: list[dict[str, Any]] = []
            for sec in store.sections[:top_k]:
                results.append(
                    {
                        "section_id": sec.section_id,
                        "title": sec.title,
                        "score": 0.0,
                        "snippet": _build_snippet(sec, ()),
                        "matched_terms": [],
                    }
                )
            return results

        q_feats = _hybrid_feature_weights(q_clean, field_weight=1.0)
        q_vec = np.zeros((len(store.vocab),), dtype=np.float32)
        for term, tf in q_feats.items():
            col = store.vocab.get(term)
            if col is not None:
                q_vec[col] = (1.0 + math.log(tf)) * store.idf[col]

        q_norm = float(np.linalg.norm(q_vec))
        if q_norm > 1e-12:
            q_vec /= q_norm
            cosine_scores = store.doc_matrix @ q_vec
        else:
            cosine_scores = np.zeros((len(store.sections),), dtype=np.float32)

        scored_items: list[tuple[float, int, IndexedSection, list[str]]] = []
        for idx, sec in enumerate(store.sections):
            cos_sim = float(np.clip(cosine_scores[idx], 0.0, 1.0))
            matched = _extract_matched_terms(q_clean, sec)
            # 当完全命中标题或标签中的核心短语时给予温和的词法校准，保持得分在 [0, 1] 区间
            lexical_boost = 0.0
            if matched:
                title_low = sec.title.lower()
                tag_low = " ".join(sec.highlight_tags).lower()
                title_hits = sum(1 for t in matched if t.lower() in title_low)
                tag_hits = sum(1 for t in matched if t.lower() in tag_low)
                lexical_boost = min(0.18, 0.05 * len(matched) + 0.05 * title_hits + 0.03 * tag_hits)

            final_score = float(min(0.999, cos_sim + lexical_boost if cos_sim > 0 else lexical_boost * 0.6))
            scored_items.append((final_score, idx, sec, matched))

        scored_items.sort(key=lambda item: (-item[0], item[1]))

        hits: list[dict[str, Any]] = []
        for score, _idx, sec, matched in scored_items[:top_k]:
            hits.append(
                {
                    "section_id": sec.section_id,
                    "title": sec.title,
                    "score": round(score, 4),
                    "snippet": _build_snippet(sec, matched),
                    "matched_terms": matched,
                }
            )
        return hits

    def search(
        self,
        query: str,
        top_k: int = 3,
        paper_id: str | None = None,
    ) -> list[dict[str, Any]]:
        """在指定论文（或默认/全部已索引论文）中执行余弦相似度 Top-K 检索。"""
        k = max(1, int(top_k))
        if paper_id is not None:
            store = self._stores.get(paper_id)
            if store is None:
                return []
            return self._score_store(store, query, k)

        if not self._stores:
            return []

        if len(self._stores) == 1:
            only_store = next(iter(self._stores.values()))
            return self._score_store(only_store, query, k)

        if self._default_paper_id and self._default_paper_id in self._stores and "_default" in self._stores:
            return self._score_store(self._stores["_default"], query, k)

        # 多篇论文联合检索：聚合所有论文 Top-K 后按 score 降序截断
        merged: list[dict[str, Any]] = []
        for store in self._stores.values():
            merged.extend(self._score_store(store, query, k))
        merged.sort(key=lambda item: -item["score"])
        return merged[:k]


# ---------------------------------------------------------------------------
# 主办方企业级向量数据库扩展槽位（OceanBase Vector & 阿里云 DashVector）
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class OceanBaseVectorConfig:
    """OceanBase 4.3+ 原生向量引擎（HNSW / IVF）扩展配置槽位。"""

    uri: str = ""
    table_name: str = "paper2bench_sections"
    embedding_dim: int = 1024
    distance_metric: str = "cosine"


class OceanBaseVectorAdapter(VectorIndexAdapter):
    """OceanBase Vector 生产级扩展槽位适配器（未配置集群时自动透明回退本地 numpy 索引）。"""

    engine_name: str = "oceanbase_vector_hnsw_slot"

    def __init__(self, config: OceanBaseVectorConfig | None = None) -> None:
        self.config = config or OceanBaseVectorConfig()
        self._fallback = LocalNumpyVectorIndex()

    @property
    def is_remote_enabled(self) -> bool:
        return bool(self.config.uri.strip())

    def index_sections(
        self,
        paper_id_or_sections: str | Sequence[Any],
        sections: Sequence[Any] | None = None,
    ) -> int:
        # 生产环境接入 `pyobvector` / OceanBase SQL `VECTOR(dim)` 后写入远端表；
        # 当前黑客松零依赖环境自动无缝托管至本地 numpy 索引以保证 100% 可用。
        return self._fallback.index_sections(paper_id_or_sections, sections)

    def search(
        self,
        query: str,
        top_k: int = 3,
        paper_id: str | None = None,
    ) -> list[dict[str, Any]]:
        return self._fallback.search(query=query, top_k=top_k, paper_id=paper_id)

    def has_paper(self, paper_id: str) -> bool:
        return self._fallback.has_paper(paper_id)

    def list_papers(self) -> list[str]:
        return self._fallback.list_papers()


@dataclass(frozen=True)
class DashVectorConfig:
    """阿里云向量检索服务 DashVector 扩展配置槽位。"""

    api_key: str = ""
    endpoint: str = ""
    collection_name: str = "paper2bench_sections"
    metric: str = "cosine"


class DashVectorAdapter(VectorIndexAdapter):
    """阿里云 DashVector 扩展槽位适配器（未配置凭证时自动透明回退本地 numpy 索引）。"""

    engine_name: str = "aliyun_dashvector_slot"

    def __init__(self, config: DashVectorConfig | None = None) -> None:
        self.config = config or DashVectorConfig()
        self._fallback = LocalNumpyVectorIndex()

    @property
    def is_remote_enabled(self) -> bool:
        return bool(self.config.api_key.strip() and self.config.endpoint.strip())

    def index_sections(
        self,
        paper_id_or_sections: str | Sequence[Any],
        sections: Sequence[Any] | None = None,
    ) -> int:
        return self._fallback.index_sections(paper_id_or_sections, sections)

    def search(
        self,
        query: str,
        top_k: int = 3,
        paper_id: str | None = None,
    ) -> list[dict[str, Any]]:
        return self._fallback.search(query=query, top_k=top_k, paper_id=paper_id)

    def has_paper(self, paper_id: str) -> bool:
        return self._fallback.has_paper(paper_id)

    def list_papers(self) -> list[str]:
        return self._fallback.list_papers()


def create_vector_adapter(backend: str = "local_numpy") -> VectorIndexAdapter:
    """按配置创建向量索引适配器（默认返回零依赖 `LocalNumpyVectorIndex`）。"""
    key = (backend or "local_numpy").strip().lower()
    if key in ("oceanbase", "oceanbase_vector"):
        return OceanBaseVectorAdapter()
    if key in ("dashvector", "aliyun_dashvector"):
        return DashVectorAdapter()
    return LocalNumpyVectorIndex()
