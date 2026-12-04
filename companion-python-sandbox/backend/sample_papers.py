"""内置 2 篇高质量微缩 AI 论文库与真实可运行复现实验代码。

严格对齐 `docs/api_contract.md` 冻结契约：
1. `flash_moe_router`: 稀疏 Top-2 混合专家路由与可微负载均衡辅助损失
2. `grouped_query_flash_attn`: 分组查询因果注意力 + 旋转位置编码与 KV-Cache 压缩
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional


FLASH_MOE_REFERENCE_CODE = '''# === HYPERPARAMETERS (LIVE DEMO TUNABLE) ===
AUX_LOSS_WEIGHT = 0.02      # 论文推荐值；改为 0.0 现场复现「专家坍塌 Routing Collapse」!
CAPACITY_FACTOR = 1.25      # 专家容量因子 CF；改为 0.8 触发超容量丢包红灯 FAIL!
NUM_EXPERTS = 8             # 专家总数 E
TOP_K = 2                   # 每 Token 激活 Top-K 专家数
ROUTER_NOISE_STD = 0.10     # 门控探索噪声标准差
NUM_TOKENS = 1024           # 批次 Token 数量 T
HIDDEN_DIM = 32             # 隐状态特征维度 D
STEPS = 80                  # 路由梯度优化步数
LEARNING_RATE = 2.1         # 门控权重学习率
# ===========================================

import json
import math
import numpy as np
import matplotlib.pyplot as plt

np.random.seed(42)

def softmax(logits):
    shifted = logits - np.max(logits, axis=-1, keepdims=True)
    exps = np.exp(shifted)
    return exps / np.sum(exps, axis=-1, keepdims=True)

def evaluate_routing(probs, top_k, capacity_factor):
    T, E = probs.shape
    top_idx = np.argsort(-probs, axis=-1)[:, :top_k]
    top_vals = np.take_along_axis(probs, top_idx, axis=-1)
    norm_weights = top_vals / np.sum(top_vals, axis=-1, keepdims=True)
    simplex_err = float(np.max(np.abs(np.sum(norm_weights, axis=-1) - 1.0)))

    counts = np.zeros(E, dtype=np.float64)
    for k in range(top_k):
        np.add.at(counts, top_idx[:, k], 1.0)

    total_assignments = float(T * top_k)
    ideal_load = total_assignments / float(E)
    capacity = math.ceil(capacity_factor * ideal_load)
    overflow = np.maximum(0.0, counts - capacity)
    drop_rate_pct = float(np.sum(overflow) / total_assignments * 100.0)

    shares = counts / total_assignments
    P_i = np.mean(probs, axis=0)
    aux_lb = float(E * np.sum(shares * P_i))
    cv = float(np.std(counts) / (np.mean(counts) + 1e-12))
    max_share = float(np.max(shares))
    active_experts = int(np.sum(counts >= ideal_load * 0.25))
    safe_shares = np.clip(shares, 1e-12, 1.0)
    entropy = float(-np.sum(safe_shares * np.log(safe_shares)))
    return {
        "counts": counts,
        "capacity": capacity,
        "ideal_load": ideal_load,
        "drop_rate_pct": drop_rate_pct,
        "aux_lb": aux_lb,
        "cv": cv,
        "max_share": max_share,
        "active_experts": active_experts,
        "entropy": entropy,
        "simplex_err": simplex_err,
    }

def run_router_trajectory(X, W_init, aux_weight, steps, lr, top_k, capacity_factor, noise_std):
    T, _ = X.shape
    E = W_init.shape[1]
    W = W_init.copy()
    # 早期热点偏置：真实 MoE 训练初期少数专家率先收敛形成赢者通吃引力
    hotspot_bias = np.zeros(E, dtype=np.float64)
    hotspot_bias[0] = 0.72
    hotspot_bias[1] = 0.50

    cv_hist = []
    for _ in range(steps):
        noise = np.random.normal(0.0, noise_std / E, size=(T, E)) if noise_std > 0 else 0.0
        logits = X @ W + hotspot_bias[None, :] + noise
        probs = softmax(logits)
        stats = evaluate_routing(probs, top_k, capacity_factor)
        cv_hist.append(stats["cv"])

        # 1) 可微负载均衡辅助损失梯度: d(aux_weight * E * sum(f_i * P_i)) / d(logits)
        f_i = stats["counts"] / float(T * top_k)
        dot_fp = np.sum(probs * f_i[None, :], axis=-1, keepdims=True)
        grad_aux_logits = (aux_weight * E / float(T)) * probs * (f_i[None, :] - dot_fp)

        # 2) 无保护时的赢者通吃正反馈强化梯度 (rich-get-richer collapse driver)
        top1_idx = np.argmax(probs, axis=-1)
        one_hot = np.zeros_like(probs)
        one_hot[np.arange(T), top1_idx] = 1.0
        grad_collapse_logits = -0.0085 * (one_hot - probs) / float(T)

        grad_W = X.T @ (grad_aux_logits + grad_collapse_logits)
        W -= lr * grad_W

    final_probs = softmax(X @ W + hotspot_bias[None, :])
    final_stats = evaluate_routing(final_probs, top_k, capacity_factor)
    return final_stats, cv_hist

# 构造 4 语义聚类合成隐状态分布
centers = np.random.normal(0.0, 0.9, size=(4, HIDDEN_DIM))
cluster_ids = np.random.randint(0, 4, size=NUM_TOKENS)
X = centers[cluster_ids] + np.random.normal(0.0, 0.65, size=(NUM_TOKENS, HIDDEN_DIM))

# 初始偏向门控矩阵（E0, E1 具有先发优势）
W_init = np.random.normal(0.0, 0.32, size=(HIDDEN_DIM, NUM_EXPERTS))
W_init[:, 0] += 0.55
W_init[:, 1] += 0.35

# 固定对照组: 无辅助损失坍塌基线 (aux_weight = 0.0)
base_stats, base_cv_hist = run_router_trajectory(
    X, W_init, aux_weight=0.0, steps=STEPS, lr=LEARNING_RATE,
    top_k=TOP_K, capacity_factor=CAPACITY_FACTOR, noise_std=ROUTER_NOISE_STD
)

# 当前实验组: 使用可调超参 AUX_LOSS_WEIGHT 与 CAPACITY_FACTOR
exp_stats, exp_cv_hist = run_router_trajectory(
    X, W_init, aux_weight=AUX_LOSS_WEIGHT, steps=STEPS, lr=LEARNING_RATE,
    top_k=TOP_K, capacity_factor=CAPACITY_FACTOR, noise_std=ROUTER_NOISE_STD
)

flops_saving_pct = round((1.0 - TOP_K / float(NUM_EXPERTS)) * 100.0, 1)
load_cv = round(exp_stats["cv"], 4)
max_share = round(exp_stats["max_share"], 4)
routing_entropy = round(exp_stats["entropy"], 3)
dropped_pct = round(exp_stats["drop_rate_pct"], 2)
active_experts = exp_stats["active_experts"]
aux_lb = round(exp_stats["aux_lb"], 4)
simplex_err = exp_stats["simplex_err"]

print(f"[Flash-MoE Bench] Running {NUM_EXPERTS}-expert Top-{TOP_K} routing (AUX_LOSS_WEIGHT={AUX_LOSS_WEIGHT}, CF={CAPACITY_FACTOR})...")
print(f"Baseline (aux=0.00): CV={base_stats['cv']:.3f}, MaxShare={base_stats['max_share']*100:.1f}%, Drop={base_stats['drop_rate_pct']:.1f}%")
print(f"Current  (aux={AUX_LOSS_WEIGHT:.2f}): CV={load_cv:.3f}, MaxShare={max_share*100:.1f}%, Active={active_experts}/{NUM_EXPERTS}, Entropy={routing_entropy:.3f}, Drop={dropped_pct:.2f}%")
if load_cv >= 0.25 or max_share >= 0.28:
    print("WARNING: Routing Collapse Detected! Hotspot experts monopolize tokens and starve cold experts.")
print("")

tests_out = []
def check(name, passed, actual, expected, detail):
    tag = "[PASS]" if passed else "[FAIL]"
    print(f"{tag} {name} ({actual} vs {expected}) | {detail}")
    tests_out.append({
        "name": name,
        "passed": bool(passed),
        "actual": actual,
        "expected": expected,
        "detail": detail,
    })

check(
    "test_top2_probability_simplex",
    simplex_err < 1e-6,
    f"max_err={simplex_err:.1e}",
    "< 1e-6",
    "Top-2 门控权重归一化误差严格满足概率单纯形约束"
)
check(
    "test_expert_load_balance",
    (load_cv < 0.25) and (max_share < 0.28),
    f"CV={load_cv:.3f}, max={max_share*100:.1f}%",
    "CV < 0.25 & max < 28%",
    "8 个专家负载分布均衡，未发生赢者通吃路由坍塌" if (load_cv < 0.25 and max_share < 0.28)
    else "检测到严重路由坍塌：热点专家垄断大量 Token，负载均衡失效！"
)
check(
    "test_capacity_drop_rate",
    dropped_pct < 8.0,
    f"drop={dropped_pct:.2f}%",
    "< 8.0%",
    f"容量因子 CF={CAPACITY_FACTOR} 下 Token 溢出丢弃率受控" if dropped_pct < 8.0
    else f"容量因子 CF={CAPACITY_FACTOR} 过紧或负载倾斜，Token 溢出丢弃率超标！"
)
check(
    "test_aux_loss_gradient_effect",
    (routing_entropy > 1.75) and (active_experts == NUM_EXPERTS),
    f"H={routing_entropy:.2f}, active={active_experts}/{NUM_EXPERTS}",
    "H > 1.75 & active=8/8",
    "辅助损失梯度成功维持高路由信息熵与全专家激活" if (routing_entropy > 1.75 and active_experts == NUM_EXPERTS)
    else "路由信息熵骤降且部分冷门专家饥饿失活！"
)
check(
    "test_sparse_flops_compression",
    flops_saving_pct >= 50.0,
    f"saved={flops_saving_pct:.1f}%",
    ">= 50.0%",
    f"仅激活 Top-{TOP_K}/{NUM_EXPERTS} 专家，前向 FFN 计算量节省 {flops_saving_pct:.1f}%"
)

passed_count = sum(1 for t in tests_out if t["passed"])
print("")
print(f"Summary: {passed_count}/{len(tests_out)} benchmark assertions passed.")
print(f"METRIC: aux_loss_weight={AUX_LOSS_WEIGHT}")
print(f"METRIC: load_cv={load_cv}")
print(f"METRIC: active_experts={active_experts}")
print(f"METRIC: max_expert_share={max_share}")
print(f"METRIC: routing_entropy={routing_entropy}")
print(f"METRIC: dropped_tokens_pct={dropped_pct}")
print(f"METRIC: flops_saving_pct={flops_saving_pct}")

metrics_payload = {
    "aux_loss_weight": AUX_LOSS_WEIGHT,
    "load_cv": load_cv,
    "active_experts": active_experts,
    "max_expert_share": max_share,
    "routing_entropy": routing_entropy,
    "dropped_tokens_pct": dropped_pct,
    "flops_saving_pct": flops_saving_pct,
    "aux_lower_bound": aux_lb,
}
print("__PAPER2BENCH_RESULT__=" + json.dumps({"metrics": metrics_payload, "tests": tests_out}, ensure_ascii=False))

# 绘制暗黑科研实验室对比图（均衡绿 vs 坍塌红强视觉冲击）
fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(11.4, 4.3), dpi=130)
fig.patch.set_facecolor("#070b14")

experts = np.arange(NUM_EXPERTS)
is_collapsed = (load_cv >= 0.25) or (dropped_pct >= 8.0)
bar_color = "#f43f5e" if is_collapsed else "#10b981"
edge_color = "#fb7185" if is_collapsed else "#34d399"
status_tag = "COLLAPSED / OVERFLOW" if is_collapsed else "BALANCED PASS"

ax1.set_facecolor("#0d1322")
ax1.bar(
    experts - 0.19, base_stats["counts"], width=0.36,
    color="#475569", alpha=0.55, edgecolor="#64748b", linewidth=0.8,
    label=f"Collapsed Ref (aux=0.0, CV={base_stats['cv']:.2f})"
)
ax1.bar(
    experts + 0.19, exp_stats["counts"], width=0.36,
    color=bar_color, alpha=0.92, edgecolor=edge_color, linewidth=1.0,
    label=f"Current Run (aux={AUX_LOSS_WEIGHT}, CV={load_cv:.2f})"
)
ax1.axhline(exp_stats["ideal_load"], color="#38bdf8", linestyle="--", linewidth=1.5, label=f"Ideal Uniform ({exp_stats['ideal_load']:.0f})")
ax1.axhline(exp_stats["capacity"], color="#f59e0b", linestyle=":", linewidth=1.7, label=f"Capacity Cap CF={CAPACITY_FACTOR} ({exp_stats['capacity']})")
ax1.set_title(f"Expert Token Load Distribution [{status_tag}]", color="#f8fafc", fontsize=11, fontweight="bold", pad=10)
ax1.set_xlabel("Expert ID", color="#cbd5e1", fontsize=9.5)
ax1.set_ylabel("Dispatched Tokens", color="#cbd5e1", fontsize=9.5)
ax1.set_xticks(experts)
ax1.set_xticklabels([f"E{i}" for i in experts], color="#cbd5e1")
ax1.tick_params(colors="#cbd5e1")
ax1.grid(axis="y", color="#1e293b", linestyle="--", alpha=0.7)
ax1.legend(facecolor="#070b14", edgecolor="#334155", labelcolor="#e2e8f0", fontsize=8, loc="upper right")

ax2.set_facecolor("#0d1322")
step_axis = np.arange(1, STEPS + 1)
ax2.plot(step_axis, base_cv_hist, color="#94a3b8", linewidth=1.8, linestyle="--", label="No-Aux Baseline CV")
ax2.plot(step_axis, exp_cv_hist, color="#f43f5e" if is_collapsed else "#38bdf8", linewidth=2.8, label=f"Current Run CV (aux={AUX_LOSS_WEIGHT})")
ax2.axhspan(0.0, 0.25, color="#10b981", alpha=0.14, label="Healthy Balance Zone (CV < 0.25)")
ax2.axhline(0.25, color="#10b981", linestyle=":", linewidth=1.3)
ax2.set_title("Routing Imbalance (CV) Dynamics Over Steps", color="#f8fafc", fontsize=11, fontweight="bold", pad=10)
ax2.set_xlabel("Optimization Step", color="#cbd5e1", fontsize=9.5)
ax2.set_ylabel("Load Coefficient of Variation (CV)", color="#cbd5e1", fontsize=9.5)
ax2.tick_params(colors="#cbd5e1")
ax2.grid(color="#1e293b", linestyle="--", alpha=0.7)
ax2.legend(facecolor="#070b14", edgecolor="#334155", labelcolor="#e2e8f0", fontsize=8, loc="upper right")

for ax in (ax1, ax2):
    for spine in ax.spines.values():
        spine.set_color("#1e293b")

plt.tight_layout(pad=1.5)
'''


GQA_ROPE_REFERENCE_CODE = '''# === HYPERPARAMETERS (LIVE DEMO TUNABLE) ===
NUM_Q_HEADS = 8             # Query 头数 H_q
NUM_KV_HEADS = 2            # KV 分组头数 H_kv (2=GQA 4x 推荐; 1=极限 MQA 8x; 8=MHA 无压缩)
ENABLE_CAUSAL_MASK = True   # 提示: 改为 False 立即触发「未来 Token 泄露」红灯 FAIL!
SEQ_LEN = 96                # 序列长度 N
HEAD_DIM = 32               # 单头维度 d_h (偶数)
BLOCK_SIZE = 24             # Flash 在线分块大小 B_c
ROPE_BASE = 10000.0         # RoPE 旋转频率基底 Theta
NUM_LAYERS = 32             # 用于估算大模型 KV-Cache 显存的层数
# ===========================================

import json
import math
import numpy as np
import matplotlib.pyplot as plt

np.random.seed(7)

assert HEAD_DIM % 2 == 0, "HEAD_DIM must be even for RoPE"
assert NUM_Q_HEADS % NUM_KV_HEADS == 0, "NUM_Q_HEADS must be divisible by NUM_KV_HEADS"
GROUP_SIZE = NUM_Q_HEADS // NUM_KV_HEADS

def apply_rope(x, positions, base=10000.0):
    D = x.shape[-1]
    inv_freq = 1.0 / (base ** (np.arange(0, D, 2, dtype=np.float64) / float(D)))
    angles = np.outer(positions, inv_freq)
    cos_a = np.cos(angles)[None, :, :]
    sin_a = np.sin(angles)[None, :, :]
    x_even = x[..., 0::2]
    x_odd = x[..., 1::2]
    out = np.empty_like(x)
    out[..., 0::2] = x_even * cos_a - x_odd * sin_a
    out[..., 1::2] = x_even * sin_a + x_odd * cos_a
    return out

def naive_gqa_attention(Q, K_kv, V_kv, causal=True):
    group = Q.shape[0] // K_kv.shape[0]
    K = np.repeat(K_kv, group, axis=0)
    V = np.repeat(V_kv, group, axis=0)
    scale = 1.0 / math.sqrt(Q.shape[-1])
    scores = np.matmul(Q, np.swapaxes(K, -1, -2)) * scale
    if causal:
        mask = np.triu(np.ones((Q.shape[1], K.shape[1]), dtype=bool), k=1)
        scores = np.where(mask[None, :, :], -1e9, scores)
    scores_max = np.max(scores, axis=-1, keepdims=True)
    probs = np.exp(scores - scores_max)
    probs = probs / np.sum(probs, axis=-1, keepdims=True)
    out = np.matmul(probs, V)
    return out, probs

def online_flash_gqa_attention(Q, K_kv, V_kv, block_size=24, causal=True):
    H_q, N, D = Q.shape
    group = H_q // K_kv.shape[0]
    scale = 1.0 / math.sqrt(D)
    O = np.zeros((H_q, N, D), dtype=np.float64)
    m = np.full((H_q, N, 1), -np.inf, dtype=np.float64)
    l = np.zeros((H_q, N, 1), dtype=np.float64)
    q_idx = np.arange(N)[:, None]

    for j_start in range(0, N, block_size):
        j_end = min(N, j_start + block_size)
        K_blk = np.repeat(K_kv[:, j_start:j_end, :], group, axis=0)
        V_blk = np.repeat(V_kv[:, j_start:j_end, :], group, axis=0)
        S_blk = np.matmul(Q, np.swapaxes(K_blk, -1, -2)) * scale
        if causal:
            k_idx = np.arange(j_start, j_end)[None, :]
            mask = k_idx > q_idx
            S_blk = np.where(mask[None, :, :], -1e9, S_blk)

        blk_max = np.max(S_blk, axis=-1, keepdims=True)
        m_new = np.maximum(m, blk_max)
        alpha = np.exp(m - m_new)
        P_blk = np.exp(S_blk - m_new)
        l_new = alpha * l + np.sum(P_blk, axis=-1, keepdims=True)
        O = (alpha * l * O + np.matmul(P_blk, V_blk)) / np.maximum(l_new, 1e-12)
        m = m_new
        l = l_new
    return O

# 构造带组内相关性的 MHA 原始多头，模拟真实大模型 GQA Mean-Pooling 转换
Q_raw = np.random.normal(0.0, 0.8, size=(NUM_Q_HEADS, SEQ_LEN, HEAD_DIM))
group_base_k = np.random.normal(0.0, 0.75, size=(2, SEQ_LEN, HEAD_DIM))
group_base_v = np.random.normal(0.0, 0.75, size=(2, SEQ_LEN, HEAD_DIM))
K_mha = np.repeat(group_base_k, NUM_Q_HEADS // 2, axis=0) + np.random.normal(0.0, 0.22, size=(NUM_Q_HEADS, SEQ_LEN, HEAD_DIM))
V_mha = np.repeat(group_base_v, NUM_Q_HEADS // 2, axis=0) + np.random.normal(0.0, 0.22, size=(NUM_Q_HEADS, SEQ_LEN, HEAD_DIM))

# 按 NUM_KV_HEADS 做分组平均池化生成 GQA / MQA 头
K_kv_raw = K_mha.reshape(NUM_KV_HEADS, GROUP_SIZE, SEQ_LEN, HEAD_DIM).mean(axis=1)
V_kv_raw = V_mha.reshape(NUM_KV_HEADS, GROUP_SIZE, SEQ_LEN, HEAD_DIM).mean(axis=1)

positions = np.arange(SEQ_LEN, dtype=np.float64)
Q_rope = apply_rope(Q_raw, positions, base=ROPE_BASE)
K_kv_rope = apply_rope(K_kv_raw, positions, base=ROPE_BASE)
K_mha_rope = apply_rope(K_mha, positions, base=ROPE_BASE)

# 1) RoPE 范数守恒与相对位置平移不变性
norm_diff = float(np.max(np.abs(np.linalg.norm(Q_rope, axis=-1) - np.linalg.norm(Q_raw, axis=-1))))
shift = 17
Q_shift = apply_rope(Q_raw, positions + shift, base=ROPE_BASE)
K_shift = apply_rope(K_kv_raw, positions + shift, base=ROPE_BASE)
rel_invariance_err = float(np.max(np.abs(np.matmul(Q_rope[0], K_kv_rope[0].T) - np.matmul(Q_shift[0], K_shift[0].T))))

# 2) Online Flash-Tiling GQA 与 Naive 物化 GQA 严格数值等价
out_naive, attn_probs = naive_gqa_attention(Q_rope, K_kv_rope, V_kv_raw, causal=ENABLE_CAUSAL_MASK)
out_flash = online_flash_gqa_attention(Q_rope, K_kv_rope, V_kv_raw, block_size=BLOCK_SIZE, causal=ENABLE_CAUSAL_MASK)
flash_max_err = float(np.max(np.abs(out_naive - out_flash)))

# 3) 相对全量 MHA 的注意力重构余弦保真度（展示 GQA vs 极限 MQA 权衡）
out_mha, _ = naive_gqa_attention(Q_rope, K_mha_rope, V_mha, causal=ENABLE_CAUSAL_MASK)
cos_fidelity = float(np.sum(out_flash * out_mha) / (np.linalg.norm(out_flash) * np.linalg.norm(out_mha) + 1e-12))

# 4) 未来 Token 信息泄露探针
mid = SEQ_LEN // 2
K_perturbed = K_kv_rope.copy()
V_perturbed = V_kv_raw.copy()
K_perturbed[:, mid:, :] += 5.0
V_perturbed[:, mid:, :] -= 5.0
out_perturbed = online_flash_gqa_attention(Q_rope, K_perturbed, V_perturbed, block_size=BLOCK_SIZE, causal=ENABLE_CAUSAL_MASK)
causal_leak_err = float(np.max(np.abs(out_flash[:, :mid, :] - out_perturbed[:, :mid, :])))

# 5) 128K 长上下文 KV-Cache 显存压缩推演 (32L, 32 Q-Heads, d_h=128, FP16)
kv_compression_ratio = float(NUM_Q_HEADS / NUM_KV_HEADS)
kv_saving_pct = round((1.0 - 1.0 / kv_compression_ratio) * 100.0, 1)
ctx_lengths = np.array([4096, 8192, 16384, 32768, 65536, 131072], dtype=np.float64)
bytes_per_token_mha = 2 * NUM_LAYERS * 32 * 128 * 2
mha_gb = (ctx_lengths * bytes_per_token_mha) / (1024.0 ** 3)
gqa_gb = mha_gb / kv_compression_ratio
mqa_gb = mha_gb / float(NUM_Q_HEADS)

print(f"[GQA-RoPE Bench] H_q={NUM_Q_HEADS}, H_kv={NUM_KV_HEADS} ({kv_compression_ratio:.1f}x), Causal={ENABLE_CAUSAL_MASK}, Block={BLOCK_SIZE}")
print(f"RoPE NormDrift={norm_diff:.2e}, ShiftErr={rel_invariance_err:.2e}, FlashMaxErr={flash_max_err:.2e}")
print(f"CausalLeakErr={causal_leak_err:.2e}, MHA-Fidelity={cos_fidelity:.4f}, 128K KV-Cache: {mha_gb[-1]:.1f}GB -> {gqa_gb[-1]:.1f}GB")
if causal_leak_err >= 1e-8:
    print("WARNING: Causal Mask Breached! Future tokens leaked into historical prefix representations!")
print("")

tests_out = []
def check(name, passed, actual, expected, detail):
    tag = "[PASS]" if passed else "[FAIL]"
    print(f"{tag} {name} ({actual} vs {expected}) | {detail}")
    tests_out.append({
        "name": name,
        "passed": bool(passed),
        "actual": actual,
        "expected": expected,
        "detail": detail,
    })

check(
    "test_rope_norm_preservation",
    norm_diff < 1e-12,
    f"drift={norm_diff:.1e}",
    "< 1e-12",
    "RoPE 正交旋转严格保持 Query 向量 L2 范数守恒"
)
check(
    "test_rope_relative_invariance",
    rel_invariance_err < 1e-10,
    f"err={rel_invariance_err:.1e}",
    "< 1e-10",
    f"全局位置平移 delta={shift} 下注意力内积保持严格相对位置不变性"
)
check(
    "test_flash_tiling_equivalence",
    flash_max_err < 1e-6,
    f"max_err={flash_max_err:.1e}",
    "< 1e-6",
    "分块在线 Softmax 与朴素全矩阵因果注意力数学完全等价"
)
check(
    "test_causal_mask_zero_leakage",
    causal_leak_err < 1e-8,
    f"leak={causal_leak_err:.2e}",
    "< 1e-8",
    "扰动后半段未来 Token 时前缀输出零漂移（严格因果隔离）" if causal_leak_err < 1e-8
    else "严重因果泄露：关闭掩码导致未来 Token 污染历史前缀输出！"
)
check(
    "test_kv_cache_compression_and_fidelity",
    (kv_compression_ratio >= 2.0) and (cos_fidelity >= 0.85),
    f"{kv_compression_ratio:.1f}x, cos={cos_fidelity:.3f}",
    ">=2x & cos>=0.85",
    f"实现 {kv_compression_ratio:.1f}x KV-Cache 显存压缩且保持 {cos_fidelity:.3f} 高注意力保真度" if (kv_compression_ratio >= 2.0 and cos_fidelity >= 0.85)
    else f"显存/精度失衡：压缩比={kv_compression_ratio:.1f}x，相对 MHA 余弦保真度跌至 {cos_fidelity:.3f}！"
)

passed_count = sum(1 for t in tests_out if t["passed"])
print("")
print(f"Summary: {passed_count}/{len(tests_out)} benchmark assertions passed.")
print(f"METRIC: kv_compression_ratio={kv_compression_ratio:.1f}x")
print(f"METRIC: kv_saving_pct={kv_saving_pct}")
print(f"METRIC: mha_cosine_fidelity={cos_fidelity:.4f}")
print(f"METRIC: flash_max_err={flash_max_err:.2e}")
print(f"METRIC: causal_leak_err={causal_leak_err:.2e}")
print(f"METRIC: kv_128k_gb={round(float(gqa_gb[-1]), 2)}")

metrics_payload = {
    "kv_compression_ratio": round(kv_compression_ratio, 2),
    "kv_saving_pct": kv_saving_pct,
    "mha_cosine_fidelity": round(cos_fidelity, 4),
    "flash_max_err": float(f"{flash_max_err:.2e}"),
    "causal_leak_err": float(f"{causal_leak_err:.2e}"),
    "kv_128k_gb": round(float(gqa_gb[-1]), 2),
}
print("__PAPER2BENCH_RESULT__=" + json.dumps({"metrics": metrics_payload, "tests": tests_out}, ensure_ascii=False))

# 绘制暗黑科研实验室双联图
fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(11.4, 4.3), dpi=130)
fig.patch.set_facecolor("#070b14")

ctx_labels = ["4K", "8K", "16K", "32K", "64K", "128K"]
x_idx = np.arange(len(ctx_labels))

ax1.set_facecolor("#0d1322")
ax1.plot(x_idx, mha_gb, marker="o", linewidth=2.3, color="#f43f5e", label="Standard MHA (1.0x)")
ax1.plot(x_idx, gqa_gb, marker="s", linewidth=2.8, color="#38bdf8", label=f"Current GQA ({NUM_Q_HEADS}Q/{NUM_KV_HEADS}KV, {kv_compression_ratio:.1f}x)")
ax1.plot(x_idx, mqa_gb, marker="^", linewidth=1.9, linestyle="--", color="#10b981", label=f"Extreme MQA ({NUM_Q_HEADS}Q/1KV, 8.0x)")
ax1.axhline(24.0, color="#f59e0b", linestyle=":", linewidth=1.7, label="Single 24GB GPU VRAM Wall")
ax1.fill_between(x_idx, gqa_gb, mha_gb, color="#38bdf8", alpha=0.13)
ax1.set_title(f"KV-Cache Scaling (128K: {mha_gb[-1]:.0f}GB -> {gqa_gb[-1]:.0f}GB)", color="#f8fafc", fontsize=11, fontweight="bold", pad=10)
ax1.set_xlabel("Context Length (Tokens)", color="#cbd5e1", fontsize=9.5)
ax1.set_ylabel("KV-Cache Memory (GB, 32L FP16)", color="#cbd5e1", fontsize=9.5)
ax1.set_xticks(x_idx)
ax1.set_xticklabels(ctx_labels, color="#cbd5e1")
ax1.tick_params(colors="#cbd5e1")
ax1.grid(color="#1e293b", linestyle="--", alpha=0.7)
ax1.legend(facecolor="#070b14", edgecolor="#334155", labelcolor="#e2e8f0", fontsize=8, loc="upper left")

ax2.set_facecolor("#0d1322")
vis_n = min(48, SEQ_LEN)
leak_flag = "FUTURE LEAK DETECTED!" if not ENABLE_CAUSAL_MASK else f"STRICT CAUSAL (Err={flash_max_err:.1e})"
im = ax2.imshow(attn_probs[0, :vis_n, :vis_n], cmap="magma", aspect="auto", origin="upper")
ax2.set_title(f"Head-0 Attention Map [{leak_flag}]", color="#f43f5e" if not ENABLE_CAUSAL_MASK else "#f8fafc", fontsize=10.5, fontweight="bold", pad=10)
ax2.set_xlabel("Key Position (j)", color="#cbd5e1", fontsize=9.5)
ax2.set_ylabel("Query Position (i)", color="#cbd5e1", fontsize=9.5)
ax2.tick_params(colors="#cbd5e1")
cbar = fig.colorbar(im, ax=ax2, fraction=0.046, pad=0.04)
cbar.ax.tick_params(colors="#cbd5e1", labelsize=8)
cbar.set_label("Attention Weight", color="#cbd5e1", fontsize=8.5)

for ax in (ax1, ax2):
    for spine in ax.spines.values():
        spine.set_color("#1e293b")

plt.tight_layout(pad=1.5)
'''


SAMPLE_PAPERS: Dict[str, Dict[str, Any]] = {
    "flash_moe_router": {
        "paper_id": "flash_moe_router",
        "title": "Flash-MoE Router: Sparse Top-2 Gating with Differentiable Load-Balancing Auxiliary Loss",
        "short_title": "Flash-MoE Router",
        "authors": ["L. Chen", "Y. Wang", "Paper2Bench Curated Benchmark"],
        "venue": "NeurIPS / SysML Canonical Micro-Paper",
        "year": 2025,
        "domain_tags": ["MoE", "Sparse Routing", "Load Balancing"],
        "abstract_summary": "提出基于可微负载均衡辅助损失的稀疏 Top-2 门控路由机制，缓解专家坍塌并控制容量丢包。",
        "default_query": "如何防止专家路由坍塌并平衡容量因子丢包？",
        "param_presets": [
            {
                "id": "balanced_default",
                "label": "✅ 论文推荐 (aux=0.02)",
                "description": "启用论文推荐负载均衡辅助损失系数，8 专家均匀分工且全部断言 PASS。",
                "find_pattern": "AUX_LOSS_WEIGHT = 0.0",
                "replace_with": "AUX_LOSS_WEIGHT = 0.02",
                "canonical_assignments": {
                    "AUX_LOSS_WEIGHT": "0.02",
                    "CAPACITY_FACTOR": "1.25",
                },
                "expected_effect": "PASS",
            },
            {
                "id": "collapse_attack",
                "label": "💥 破坏实验：关闭均衡损失 (aux=0.0)",
                "description": "将辅助损失系数归零，现场复现路由坍塌并击穿负载均衡断言！",
                "find_pattern": "AUX_LOSS_WEIGHT = 0.02",
                "replace_with": "AUX_LOSS_WEIGHT = 0.0",
                "canonical_assignments": {
                    "AUX_LOSS_WEIGHT": "0.0",
                    "CAPACITY_FACTOR": "1.25",
                },
                "expected_effect": "FAIL",
            },
            {
                "id": "tight_capacity",
                "label": "⚠️ 极限压缩容量因子 (CF=0.8)",
                "description": "压缩容量因子至 0.8，触发专家缓冲区溢出并击穿 Token 丢弃率阈值。",
                "find_pattern": "CAPACITY_FACTOR = 1.25",
                "replace_with": "CAPACITY_FACTOR = 0.8",
                "canonical_assignments": {
                    "AUX_LOSS_WEIGHT": "0.02",
                    "CAPACITY_FACTOR": "0.8",
                },
                "expected_effect": "FAIL",
            },
        ],
        "sections": [
            {
                "section_id": "sec_abstract",
                "title": "1. 摘要与问题背景",
                "text": (
                    "稀疏混合专家（MoE）通过条件计算将模型参数容量与单 Token FLOPs 解耦，"
                    "仅激活 Top-2/8 专家即可节省 75% 前向计算量。但门控网络在训练初期极易陷入少数热点专家"
                    "垄断 Token 的路由坍塌（Routing Collapse）困境，导致冷门专家梯度饥饿与硬件 All-to-All 长尾拥塞。"
                    "本文提出可微负载均衡辅助损失 L_aux = alpha * N * sum(f_i * P_i) 联合容量感知调度，"
                    "将专家负载变异系数 CV 稳定压降至 0.25 以下。"
                ),
                "formulas": [
                    "y = \\sum_{i \\in \\text{TopK}(G(x), 2)} \\tilde{G}(x)_i E_i(x)",
                    "\\mathcal{L}_{aux} = \\alpha \\cdot N \\sum_{i=1}^{N} f_i \\cdot P_i",
                ],
                "highlight_tags": ["Top-2 Gating", "Routing Collapse", "75% FLOPs Saving"],
            },
            {
                "section_id": "sec_gating",
                "title": "2. Sparse Top-2 路由与门控概率分布",
                "text": (
                    "门控层通过线性投影 z = x W_g + eps 计算每个 Token 对 N=8 个专家的打分并经 Softmax 得到概率分布 P。"
                    "为避免冷门专家陷入零梯度死区，注入微幅高斯抖动噪声 eps ~ N(0, sigma^2 / N^2)。"
                    "前向计算仅路由至概率最高的 Top-2 专家，并在选中子集上执行局部概率单纯形重归一化，"
                    "保证激活权重和严格等于 1，避免输出尺度随稀疏化发生漂移。"
                ),
                "formulas": [
                    "G(x) = \\text{Softmax}(x W_g + \\epsilon), \\quad \\epsilon \\sim \\mathcal{N}(0, \\sigma^2/N^2)",
                    "\\tilde{G}(x)_j = \\frac{G(x)_j}{\\sum_{m \\in \\text{Top2}(x)} G(x)_m}, \\quad \\sum_{j \\in \\text{Top2}} \\tilde{G}(x)_j = 1",
                ],
                "highlight_tags": ["Sparse Top-2", "Probability Simplex", "Jitter Noise"],
            },
            {
                "section_id": "sec_aux_loss",
                "title": "3. 负载均衡辅助损失推导",
                "text": (
                    "当门控网络缺乏显式均衡惩罚时，赢者通吃的梯度正反馈会导致前 2 个热点专家吸纳超过 60% Token。"
                    "引入可微辅助负载均衡损失 L_aux = alpha * N * sum(f_i * P_i)，其中 f_i 为实际分派到专家 i 的 Token 占比，"
                    "P_i 为批次内专家 i 的平均门控概率。尽管 f_i 含不可微指示函数，但通过 P_i 回传的零和推拉梯度"
                    "dL_aux/dz_{t,i} = (alpha * N / T) * P_{t,i} * (f_i - sum_j P_{t,j} f_j) 能精准压低高负载专家打分；"
                    "由柯西-施瓦茨不等式可知，均匀分派时 N * sum(f_i * P_i) 取理论极小值 1.0。"
                ),
                "formulas": [
                    "f_i = \\frac{1}{T \\cdot k} \\sum_{t=1}^{T} \\mathbb{I}[i \\in \\text{TopK}(x_t)], \\quad P_i = \\frac{1}{T} \\sum_{t=1}^{T} P_{t,i}",
                    "\\frac{\\partial \\mathcal{L}_{aux}}{\\partial z_{t,i}} = \\frac{\\alpha N}{T} P_{t,i} \\left(f_i - \\sum_{j=1}^{N} P_{t,j} f_j\\right)",
                ],
                "highlight_tags": ["负载均衡", "辅助损失", "alpha = 0.02", "可微梯度"],
            },
            {
                "section_id": "sec_capacity",
                "title": "4. 容量因子与 Token Overflow 丢弃分析",
                "text": (
                    "为在 GPU 张量并行中保持静态张量形状，每个专家分配固定缓冲区容量 C = ceil(CF * T * k / N)。"
                    "推荐容量因子 CF = 1.25 在显存冗余与丢包率间取得平衡：若路由均衡，溢出丢弃率低于 2%；"
                    "一旦负载均衡失效（alpha = 0.0）或人为压缩容量因子（如 CF = 0.8），超容 Token 将被迫触发溢出丢弃"
                    "（仅走残差直通支路跳过专家 FFN），导致深层语义表达退化与 All-to-All 通信尾延迟飙升。"
                ),
                "formulas": [
                    "C = \\lceil \\text{CF} \\cdot \\frac{T \\cdot k}{N} \\rceil, \\quad \\text{DropRate} = \\frac{\\sum_{i=1}^{N} \\max(0, \\text{count}_i - C)}{T \\cdot k}",
                ],
                "highlight_tags": ["Capacity Factor", "Token Overflow", "Residual Bypass"],
            },
            {
                "section_id": "sec_experiments",
                "title": "5. 最小数值基准验证协议与消融假设",
                "text": (
                    "在 N=8, Top-2, T=1024, CF=1.25 的四簇隐状态微基准上，论文声明在推荐系数 AUX_LOSS_WEIGHT = 0.02 下，"
                    "80 步内专家负载 CV < 0.25、单专家最大占比 < 28%、路由信息熵 H > 1.75 且丢包率 < 8%。"
                    "但论文隐含三项脆弱假设：未给出辅助损失系数的自动退火边界（归零即确定性坍塌，过大又破坏语义聚类），"
                    "对小批次统计方差敏感，且默认所有专家硬件算力同构。"
                ),
                "formulas": [
                    "\\text{CV} = \\frac{\\text{std}(c)}{\\text{mean}(c)} < 0.25, \\quad H = -\\sum_{i=1}^{N} f_i \\ln f_i > 1.75",
                ],
                "highlight_tags": ["微基准消融", "CV < 0.25", "假设敏感性"],
            },
        ],
        "reference_code": FLASH_MOE_REFERENCE_CODE,
    },
    "grouped_query_flash_attn": {
        "paper_id": "grouped_query_flash_attn",
        "title": "Grouped-Query Causal Attention with Rotary Position Embedding (RoPE) and KV-Cache Compression",
        "short_title": "GQA + RoPE Attention",
        "authors": ["M. Lin", "H. Zhou", "Paper2Bench Curated Benchmark"],
        "venue": "ICML / Efficient LLM Canonical Micro-Paper",
        "year": 2025,
        "domain_tags": ["GQA", "RoPE", "KV-Cache 4x", "Flash Tiling"],
        "abstract_summary": "融合分组查询注意力（GQA）、旋转位置编码（RoPE）与分块在线 Softmax，实现 4x KV-Cache 显存压缩与零未来泄露因果等价。",
        "default_query": "GQA 与 RoPE 如何兼顾 4x KV-Cache 显存压缩与严格因果等价性？",
        "param_presets": [
            {
                "id": "gqa_4x_default",
                "label": "✅ 标准 GQA 4x 压缩 (KV=2)",
                "description": "启用标准 GQA 4x 压缩与严格因果掩码，5 项数值与防泄露断言全绿 PASS。",
                "find_pattern": "ENABLE_CAUSAL_MASK = False",
                "replace_with": "ENABLE_CAUSAL_MASK = True",
                "canonical_assignments": {
                    "NUM_KV_HEADS": "2",
                    "ENABLE_CAUSAL_MASK": "True",
                },
                "expected_effect": "PASS",
            },
            {
                "id": "causal_leak_attack",
                "label": "💥 破坏实验：关闭因果掩码",
                "description": "关闭因果掩码触发未来 Token 信息泄露，断言翻红 FAIL 且热力图右上三角亮起泄露斑块！",
                "find_pattern": "ENABLE_CAUSAL_MASK = True",
                "replace_with": "ENABLE_CAUSAL_MASK = False",
                "canonical_assignments": {
                    "NUM_KV_HEADS": "2",
                    "ENABLE_CAUSAL_MASK": "False",
                },
                "expected_effect": "FAIL",
            },
            {
                "id": "mqa_extreme_attack",
                "label": "⚠️ 极限 MQA 8x 压缩 (KV=1)",
                "description": "压缩至单 KV 头（MQA 8x），直观对比显存骤降与相对 MHA 注意力保真度下滑的 Pareto 权衡。",
                "find_pattern": "NUM_KV_HEADS = 2",
                "replace_with": "NUM_KV_HEADS = 1",
                "canonical_assignments": {
                    "NUM_KV_HEADS": "1",
                    "ENABLE_CAUSAL_MASK": "True",
                },
                "expected_effect": "FAIL",
            },
        ],
        "sections": [
            {
                "section_id": "sec_abstract",
                "title": "1. 摘要与 KV-Cache 带宽瓶颈",
                "text": (
                    "长上下文自回归大模型推理的核心瓶颈并非矩阵算力，而是随序列长度线性膨胀的 KV-Cache 显存带宽墙。"
                    "以 32 层、32 头 FP16 模型在 128K 上下文推理为例，标准多头注意力（MHA）单请求 KV-Cache 即高达 64.0 GB，"
                    "远超单张 24GB 显卡显存容量。本文统一分组查询注意力（GQA）、旋转位置编码（RoPE）与分块在线 Softmax，"
                    "实现 4x KV-Cache 显存压缩（降至 16.0 GB）与 < 1e-6 严格数值等价。"
                ),
                "formulas": [
                    "\\text{KV\\_Bytes} = 2 \\cdot L \\cdot N \\cdot H_{kv} \\cdot d_h \\cdot \\text{sizeof}(\\text{FP16})",
                    "\\text{CompressionRatio} = H_q / H_{kv} = G",
                ],
                "highlight_tags": ["KV-Cache 4x", "Memory Wall", "Flash Tiling"],
            },
            {
                "section_id": "sec_gqa_arch",
                "title": "2. 分组查询映射与共享头机制",
                "text": (
                    "传统 MHA 为每个 Query 头维护独立 KV 缓存，显存开销最大；而极端 MQA（H_kv = 1）强迫所有 Query 头共享单组 KV，"
                    "在多步推理与长程检索中易诱发多头表征坍塌。GQA 将 H_q = 8 个 Query 头划分为 H_kv = 2 组（每组 G = 4），"
                    "组内共享经过均值池化对齐的 Key/Value 投影，在节省 75% KV-Cache 显存的同时保持高注意力保真度。"
                ),
                "formulas": [
                    "K^{(g)} = \\frac{1}{G} \\sum_{r=1}^{G} K_{(g-1)G + r}, \\quad Q_h \\text{ attends to } (K^{\\lfloor h/G \\rfloor}, V^{\\lfloor h/G \\rfloor})",
                ],
                "highlight_tags": ["GQA", "Grouped Sharing", "Pareto Tradeoff"],
            },
            {
                "section_id": "sec_rope",
                "title": "3. RoPE 二维旋转矩阵与相对距离不变性",
                "text": (
                    "RoPE 将单头维度 d_h 拆分为 d_h/2 对二维平面，以几何级数角频率 theta_k = base^(-2k/d_h) 对 Query 与 Key "
                    "施加正交旋转变换 R_m。由于旋转矩阵严格正交，变换天然满足 L2 范数守恒 ||R_m q|| = ||q||，"
                    "且任意两位置内积 <R_m q, R_n k> = <q, R_{n-m} k> 仅取决于相对位移 (n - m)，具备严格平移不变性。"
                ),
                "formulas": [
                    "\\theta_k = \\text{base}^{-2k/d_h}, \\quad \\langle R_m q, R_n k \\rangle = \\langle q, R_{n-m} k \\rangle",
                    "\\|R_m q\\|_2 = \\|q\\|_2",
                ],
                "highlight_tags": ["RoPE", "正交旋转", "相对位置不变性"],
            },
            {
                "section_id": "sec_kv_cache",
                "title": "4. 分块在线 Softmax 与显存压缩推导",
                "text": (
                    "除 KV-Cache 压缩外，标准注意力需物化 O(N^2) 中间权重矩阵。本文沿 Key/Value 维度以块大小 B_c 分片，"
                    "逐块维护行级最大值 m_new 与归一化分母 l_new，利用在线 log-sum-exp 重缩放公式增量累加输出，"
                    "并在块内强制施加 k > q 上三角负无穷因果屏蔽掩码，杜绝未来 Token 信息向历史前缀泄露。"
                ),
                "formulas": [
                    "m_{\\text{new}} = \\max(m, \\max(S_{\\text{blk}})), \\quad \\alpha = e^{m - m_{\\text{new}}}",
                    "O_{\\text{new}} = \\frac{\\alpha l \\cdot O + e^{S_{\\text{blk}} - m_{\\text{new}}} V_{\\text{blk}}}{\\alpha l + \\sum e^{S_{\\text{blk}} - m_{\\text{new}}}}",
                ],
                "highlight_tags": ["Online Softmax", "Causal Mask", "O(N*B) SRAM"],
            },
            {
                "section_id": "sec_experiments",
                "title": "5. 数值等价性、因果屏蔽与长序列压测",
                "text": (
                    "我们在 H_q=8, H_kv=2, N=96, B_c=24 微基准上实测五项硬指标：RoPE 范数漂移 < 1e-12、平移不变性误差 < 1e-10、"
                    "分块在线 Flash GQA 与朴素全矩阵最大误差 < 1e-6、未来扰动前缀零泄露，以及 4.0x KV-Cache 压缩。"
                    "潜在边界风险在于：超长外推超过训练窗时固定基底 theta=10000 会产生高频相位混叠，且压缩至 MQA (H_kv=1) 会显著损伤保真度。"
                ),
                "formulas": [
                    "\\max |O_{\\text{flash}} - O_{\\text{naive}}| < 10^{-6}, \\quad \\text{LeakErr} = 0",
                ],
                "highlight_tags": ["因果屏蔽验证", "数值等价", "外推混叠风险"],
            },
        ],
        "reference_code": GQA_ROPE_REFERENCE_CODE,
    },
}


def list_sample_papers() -> List[Dict[str, Any]]:
    """返回所有内置样本论文列表（去除内部 reference_code 供 /api/samples 响应使用）。"""
    out: List[Dict[str, Any]] = []
    for paper in SAMPLE_PAPERS.values():
        item = {k: v for k, v in paper.items() if k != "reference_code"}
        out.append(item)
    return out


def get_sample_paper(paper_id: str) -> Optional[Dict[str, Any]]:
    """按 paper_id 获取完整内置样本论文（含 reference_code）。"""
    return SAMPLE_PAPERS.get(paper_id)
