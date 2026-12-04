/**
 * Paper2Bench Canonical Micro-Paper Catalog (Pure Data Module, Zero DOM Dependencies).
 * Safe to import from both main workbench (script.js) and cross-site action bridge.
 * All formulas use clean Unicode math typography with zero raw LaTeX backslashes.
 */

export const PAPERS_DATA = [
  {
    id: "flash_moe_router",
    shortLabel: "Flash-MoE",
    icon: "⚡",
    title: "Flash-MoE: Sparse Top-2 Gating with Differentiable Load-Balancing Auxiliary Loss",
    authors: "A. Chen, M. Patel, K. Takahashi · Systems & Foundation Models Lab",
    venue: "NeurIPS / MLSys Canonical Micro-Paper",
    year: 2025,
    domainTags: ["Sparse MoE", "Top-2 Routing", "Load Balancing", "Capacity Factor"],
    abstract:
      "Sparse Mixture-of-Experts (MoE) scales model capacity at sub-linear FLOPs by dispatching each token to Top-2 experts. Without an explicit differentiable load-balancing loss, rich-get-richer gating feedback collapses traffic onto a single hotspot expert, overflowing static capacity buffers and dropping tokens. This micro-paper verifies the quantitative phase boundary between balanced throughput and routing collapse.",
    quickQueries: ["routing collapse", "auxiliary loss", "capacity factor", "token drop"],
    claims: [
      {
        text: "Calibrated auxiliary loss (α = 0.02) holds expert load CV below 0.25 with zero token dropping at C = 1.25.",
        section_id: "sec_2",
      },
      {
        text: "Setting α = 0.0 triggers winner-take-all hotspot collapse onto E3, breaching capacity buffers.",
        section_id: "sec_4",
      },
      {
        text: "Sub-unit capacity factor (C = 0.80) forces > 15% token overflow even under balanced routing.",
        section_id: "sec_3",
      },
    ],
    sections: [
      {
        section_id: "sec_1",
        title: "1. Sparse Top-2 Noisy Gating Formulation",
        takeaway: "Each token selects its Top-2 experts from noisy linear router logits; softmax weights are conserved on the active pair.",
        formulas: [
          "h(x) = x · W_g + ε,   ε ∼ 𝒩(0, σ²I),   W_g ∈ ℝ^{d × E}",
          "G(x) = Softmax(TopK(h(x), k = 2)),   ∑_{e ∈ Top2} G_e(x) = 1",
        ],
        content:
          "Given T input tokens x_t ∈ ℝ^d, a lightweight router projects each representation onto E = 8 expert logits with Gaussian exploration noise σ. Only the Top-2 experts execute per token, keeping active compute constant while expanding total parameters by E / k = 4×.",
        tags: ["Top-2 Gating", "Noisy Router", "Simplex Conservation"],
      },
      {
        section_id: "sec_2",
        title: "2. Differentiable Load-Balancing Auxiliary Loss",
        takeaway: "The inner product between dispatched load fraction f_i and mean probability P_i penalizes overloaded experts.",
        formulas: [
          "ℒ_aux = α · E · ∑_{i=1..E} f_i · P_i",
          "f_i = (1 / (k·T)) ∑_{t=1..T} 𝕀(i ∈ Top2(x_t)),   P_i = (1 / T) ∑_{t=1..T} p_i(x_t)",
        ],
        content:
          "Because Top-K indicator counts f_i are piecewise constant, gradients flow exclusively through the smooth router probability mean P_i weighted by f_i. Under uniform load f_i = P_i = 1/E, ℒ_aux attains its global minimum α. A calibrated α = 0.02 keeps expert variance tightly bounded without distorting task representations.",
        tags: ["Auxiliary Loss", "Differentiable Penalty", "Gradient Balance"],
      },
      {
        section_id: "sec_3",
        title: "3. Static Capacity Buffers & Token Overflow",
        takeaway: "Fixed TPU/GPU dispatch buffers drop any token exceeding Cap = ⌈(k·T / E) · C⌉.",
        formulas: [
          "Cap = ⌈(k · T / E) · C⌉",
          "DropRate = (1 / (k · T)) · ∑_{i=1..E} max(0, Load_i − Cap)",
        ],
        content:
          "Hardware-efficient MoE kernels pre-allocate fixed-shape tensors per expert controlled by capacity factor C. Setting C = 1.25 provides 25% headroom above the mean load (k·T / E), achieving zero dropped tokens when routing is balanced. Lowering C below 1.0 guarantees structural overflow regardless of auxiliary regularization.",
        tags: ["Capacity Factor", "Token Drop", "Static Dispatch"],
      },
      {
        section_id: "sec_4",
        title: "4. Winner-Take-All Routing Collapse Dynamics",
        takeaway: "Removing ℒ_aux (α = 0) allows positive feedback to concentrate > 40% of tokens on a single hotspot expert.",
        formulas: [
          "CV = σ(Load) / μ(Load),   H_norm = (−∑ p_i · log₂ p_i) / log₂(E)",
          "α = 0 ⇒ ∂ℒ_aux / ∂W_g = 0 ⇒ Hotspot Share > 40%, DropRate > 25%",
        ],
        content:
          "During iterative optimization, experts that initially match dominant semantic clusters receive more gradient updates, increasing their logit margin in subsequent steps. Without the restoring force −α·E·f_i, traffic snowballs onto a single expert (E3), spiking load CV above 0.85 and causing massive capacity buffer truncation.",
        tags: ["Routing Collapse", "Hotspot E3", "Coefficient of Variation"],
      },
      {
        section_id: "sec_5",
        title: "5. Reproducibility Benchmarks & Quantitative Thresholds",
        takeaway: "Five deterministic numerical assertions verify load balance, hotspot ceiling, overflow rate, and probability conservation.",
        formulas: [
          "Pass Criteria: CV ≤ 0.25 ∧ MaxShare ≤ 26% ∧ DropRate ≤ 5.0%",
          "Simplex Check: max_t |∑_{i=1..E} p_i(x_t) − 1| ≤ 10⁻⁶",
        ],
        content:
          "Our browser-native numerical simulation runs 80 deterministic routing-and-gradient steps across T = 256 tokens and E experts. All five assertions pass under paper baseline hyperparameters and cleanly falsify when α is ablated to 0.0 or C is compressed to 0.80.",
        tags: ["Verification", "5-Test Matrix", "Deterministic Seed"],
      },
    ],
    diagram: {
      title: "Flash-MoE Sparse Top-2 Routing & Auxiliary Balance Architecture",
      subtitle: "Click any node to laser-trace its mathematical section in the paper outline",
      svg_spec: {
        viewBox: "0 0 820 278",
        legend: [
          { kind: "input", color: "#38bdf8", label: "Input / Verified Out" },
          { kind: "router", color: "#22d3ee", label: "Top-2 Gating Core" },
          { kind: "loss", color: "#f59e0b", label: "Aux Balance Loss" },
          { kind: "expert", color: "#a855f7", label: "Expert Pool" },
          { kind: "risk", color: "#f43f5e", label: "Collapse Fault Gate" },
        ],
      },
      nodes: [
        {
          id: "moe_in",
          label: "Input Tokens X",
          sublabel: "[T=256 × d=16]",
          kind: "input",
          x: 20,
          y: 96,
          width: 142,
          height: 76,
          linked_section_id: "sec_1",
          tooltip: "Clustered token hidden states fed into the sparse gating layer.",
        },
        {
          id: "moe_router",
          label: "Top-2 Noisy Router",
          sublabel: "Softmax(x·W_g + ε)",
          kind: "router",
          x: 210,
          y: 26,
          width: 162,
          height: 76,
          linked_section_id: "sec_1",
          tooltip: "Projects tokens to E experts and selects Top-2 normalized gates.",
        },
        {
          id: "moe_aux",
          label: "Aux Balance Loss",
          sublabel: "α·E·∑ f_i·P_i",
          kind: "loss",
          x: 210,
          y: 174,
          width: 162,
          height: 76,
          linked_section_id: "sec_2",
          tooltip: "Differentiable load-balancing penalty restoring uniform expert traffic.",
        },
        {
          id: "moe_pool",
          label: "8× Expert Buffers",
          sublabel: "Cap = ⌈2T/E · C⌉",
          kind: "expert",
          x: 430,
          y: 26,
          width: 162,
          height: 76,
          linked_section_id: "sec_3",
          tooltip: "Static-capacity FFN slots; tokens beyond Cap are dropped.",
        },
        {
          id: "moe_risk",
          label: "Collapse Monitor",
          sublabel: "CV / DropRate Gate",
          kind: "risk",
          x: 430,
          y: 174,
          width: 162,
          height: 76,
          linked_section_id: "sec_4",
          tooltip: "Detects winner-take-all E3 overload when α = 0 or C < 1.0.",
        },
        {
          id: "moe_out",
          label: "Bench Assertions",
          sublabel: "5-Test Audit Pass",
          kind: "input",
          x: 648,
          y: 96,
          width: 152,
          height: 76,
          linked_section_id: "sec_5",
          tooltip: "Evaluates 5 deterministic assertions and exports SHA-256 audit proof.",
        },
      ],
      edges: [
        { source: "moe_in", target: "moe_router", label: "x_t", style: "solid" },
        { source: "moe_router", target: "moe_aux", label: "f_i, P_i", style: "solid" },
        { source: "moe_aux", target: "moe_router", label: "−∇ℒ_aux", style: "dashed" },
        { source: "moe_router", target: "moe_pool", label: "Top-2", style: "solid" },
        { source: "moe_pool", target: "moe_risk", label: "Load_i", style: "dashed" },
        { source: "moe_pool", target: "moe_out", label: "Output", style: "solid" },
        { source: "moe_risk", target: "moe_out", label: "Metrics", style: "solid" },
      ],
    },
    critic: {
      overall_score: 76,
      risk_level: "HIGH",
      verdict: "Strong sparse efficiency at calibrated α, but brittle to zero auxiliary weight or tight capacity buffers.",
      dimensions: [
        { name: "Novelty", score: 86, max_score: 100 },
        { name: "Math Rigor", score: 82, max_score: 100 },
        { name: "Reproducibility", score: 88, max_score: 100 },
        { name: "Engineering", score: 78, max_score: 100 },
        { name: "Robustness", score: 48, max_score: 100 },
      ],
      vulnerabilities: [
        {
          id: "moe_v1",
          severity: "CRITICAL",
          title: "Winner-Take-All Routing Collapse at α = 0.0",
          linked_section_id: "sec_4",
          evidence: "Section 4 notes that setting α = 0 disables ∂ℒ_aux / ∂W_g completely.",
          mechanism: "Positive semantic-cluster feedback drives > 42% of tokens to E3, piercing the capacity buffer and dropping > 25% of tokens.",
          falsify_label: "Ablate α = 0.0",
          falsify_params: { aux_loss_weight: 0.0, capacity_factor: 1.25 },
        },
        {
          id: "moe_v2",
          severity: "HIGH",
          title: "Structural Token Overflow under Sub-Unit Capacity (C = 0.8)",
          linked_section_id: "sec_3",
          evidence: "Section 3 static buffer formula Cap = ⌈(2T / E) · C⌉ truncates tokens whenever C < 1.0.",
          mechanism: "Even with balanced experts, buffer capacity falls 20% below average demand, guaranteeing severe token loss.",
          falsify_label: "Test C = 0.8",
          falsify_params: { aux_loss_weight: 0.02, capacity_factor: 0.8 },
        },
        {
          id: "moe_v3",
          severity: "MEDIUM",
          title: "Exploration Starvation at Near-Zero Noise & Weak α",
          linked_section_id: "sec_1",
          evidence: "Section 1 assumes σ > 0 Gaussian noise prevents early router lock-in.",
          mechanism: "Removing jitter while weakening α slows load redistribution and amplifies load variance.",
          falsify_label: "Test σ = 0.0",
          falsify_params: { aux_loss_weight: 0.002, router_noise_std: 0.0 },
        },
      ],
    },
    paramsSpec: {
      aux_loss_weight: {
        label: "Aux Loss Weight (α)",
        type: "number",
        default: 0.02,
        min: 0.0,
        max: 0.5,
        step: 0.005,
        unit: "",
      },
      capacity_factor: {
        label: "Capacity Factor (C)",
        type: "number",
        default: 1.25,
        min: 0.5,
        max: 2.5,
        step: 0.05,
        unit: "×",
      },
      num_experts: {
        label: "Experts (E)",
        type: "integer",
        default: 8,
        min: 4,
        max: 16,
        step: 2,
        unit: "",
      },
      router_noise_std: {
        label: "Router Noise (σ)",
        type: "number",
        default: 0.1,
        min: 0.0,
        max: 0.5,
        step: 0.02,
        unit: "",
      },
    },
    presets: [
      {
        id: "moe_baseline",
        label: "✓ Baseline (α=0.02)",
        kind: "pass",
        params: { aux_loss_weight: 0.02, capacity_factor: 1.25, num_experts: 8, router_noise_std: 0.1 },
      },
      {
        id: "moe_ablate_aux",
        label: "💥 Ablate Aux Loss (0.0)",
        kind: "fail",
        params: { aux_loss_weight: 0.0, capacity_factor: 1.25, num_experts: 8, router_noise_std: 0.1 },
      },
      {
        id: "moe_tight_cap",
        label: "💥 Tight Cap (C=0.8)",
        kind: "fail",
        params: { aux_loss_weight: 0.02, capacity_factor: 0.8, num_experts: 8, router_noise_std: 0.1 },
      },
    ],
  },

  {
    id: "grouped_query_flash_attn",
    shortLabel: "GQA+RoPE",
    icon: "🧠",
    title: "GQA-Flash: Grouped-Query Causal Attention with RoPE & Online Block Tiling",
    authors: "E. Vance, R. Sundaram, L. Moreau · Long-Context Architecture Group",
    venue: "ICLR / ICML Canonical Micro-Paper",
    year: 2025,
    domainTags: ["GQA", "RoPE Isometry", "Flash Tiling", "Causal Mask", "KV-Cache"],
    abstract:
      "Long-context autoregressive decoding is memory-bandwidth bound by the KV-cache. Combining Grouped-Query Attention (GQA), orthogonal Rotary Positional Embeddings (RoPE), and blockwise online log-sum-exp tiling slashes 128K KV memory by 4×–8× while matching exact attention to machine precision—provided strict lower-triangular causal masking prevents future-token leakage.",
    quickQueries: ["KV cache", "causal mask", "RoPE norm", "online softmax"],
    claims: [
      {
        text: "RoPE preserves L2 norm and relative displacement invariance to float64 machine precision (~10⁻¹⁵).",
        section_id: "sec_1",
      },
      {
        text: "Blockwise online softmax matches naive full-matrix attention within < 10⁻¹¹ max absolute error.",
        section_id: "sec_4",
      },
      {
        text: "Disabling the causal mask immediately leaks future-token perturbations into earlier representations.",
        section_id: "sec_5",
      },
    ],
    sections: [
      {
        section_id: "sec_1",
        title: "1. Rotary Positional Embedding (RoPE) Orthogonal Rotation",
        takeaway: "2D block rotations inject absolute position m while preserving vector norms exactly.",
        formulas: [
          "R_θ(m) · q = [q_{2j}·cos(mθ_j) − q_{2j+1}·sin(mθ_j), q_{2j}·sin(mθ_j) + q_{2j+1}·cos(mθ_j)]",
          "θ_j = 10000^(−2j / d_head),   ‖R_θ(m) · q‖₂ = ‖q‖₂",
        ],
        content:
          "Each pair of head channels rotates in ℝ² by angle m·θ_j. Because 2×2 rotation matrices are strictly orthogonal (RᵀR = I), RoPE introduces zero norm amplification across arbitrarily long sequence positions.",
        tags: ["RoPE", "Orthogonal Isometry", "Float64 Precision"],
      },
      {
        section_id: "sec_2",
        title: "2. Relative Displacement Invariance Property",
        takeaway: "Inner products of rotated queries and keys depend solely on relative offset (n − m).",
        formulas: [
          "⟨R_θ(m) · q, R_θ(n) · k⟩ = qᵀ · R_θ(n − m) · k",
          "Shift Error = |⟨R_θ(m + Δ)q, R_θ(n + Δ)k⟩ − ⟨R_θ(m)q, R_θ(n)k⟩| ≈ 0",
        ],
        content:
          "Translation invariance allows attention heads to generalize across sequence positions without explicit relative bias tables. Shifting both query and key by any integer Δ leaves their dot-product logits numerically invariant.",
        tags: ["Relative Position", "Shift Invariance", "Inner Product"],
      },
      {
        section_id: "sec_3",
        title: "3. Grouped-Query KV-Cache Memory Compression",
        takeaway: "Sharing n_kv = 2 key-value heads across n_q = 8 query heads cuts 128K KV memory by 4.0×.",
        formulas: [
          "Mem_KV(L) = 2 · n_layers · L · n_kv · d_head · 2 bytes",
          "Compression Ratio = n_q / n_kv   (MHA=1×, GQA-2=4×, MQA-1=8×)",
        ],
        content:
          "At 128K context length (32 layers, d_head = 128, FP16), standard 8-head MHA consumes 16.0 GB of KV-cache per sequence. Grouping 4 query heads per KV head (n_kv = 2) compresses KV memory to 4.0 GB while MQA (n_kv = 1) reaches 2.0 GB.",
        tags: ["KV-Cache", "GQA Compression", "128K Context"],
      },
      {
        section_id: "sec_4",
        title: "4. Online Blockwise Flash Softmax Tiling",
        takeaway: "Streaming max m_i and normalizer ℓ_i across tiles of size B avoids materializing the L × L matrix.",
        formulas: [
          "m_new = max(m_old, max(S_blk)),   ℓ_new = e^(m_old − m_new)·ℓ_old + ∑ e^(S_blk − m_new)",
          "O_new = (ℓ_old · e^(m_old − m_new)·O_old + P_blk · V_blk) / ℓ_new",
        ],
        content:
          "Flash tiling partitions keys and values into blocks of size B (e.g. 16). Rescaling running accumulators on the fly yields outputs mathematically identical to global softmax without O(L²) HBM traffic.",
        tags: ["Flash Attention", "Online Softmax", "Log-Sum-Exp"],
      },
      {
        section_id: "sec_5",
        title: "5. Strict Causal Masking & Anti-Leakage Verification",
        takeaway: "Setting S_ij = −∞ for j > i guarantees zero future-token perturbation leakage.",
        formulas: [
          "Mask: S_ij = −∞ ∀ j > i",
          "Leakage = max_{i < L/2} ‖O(X + δ_{t ≥ L/2})_i − O(X)_i‖_∞ = 0",
        ],
        content:
          "Autoregressive language modeling breaks completely if any prefix token i < L/2 attends to suffix keys j > i. Perturbing the second half of the sequence detects causal mask bugs instantaneously via non-zero prefix output drift.",
        tags: ["Causal Mask", "Future Leakage", "Autoregressive Safety"],
      },
    ],
    diagram: {
      title: "GQA-Flash Causal Attention, RoPE & Online Tiling Pipeline",
      subtitle: "Click any block to inspect its exact mathematical formulation on the left",
      svg_spec: {
        viewBox: "0 0 820 278",
        legend: [
          { kind: "input", color: "#38bdf8", label: "Q/K/V & Output" },
          { kind: "router", color: "#22d3ee", label: "RoPE & Flash Tile" },
          { kind: "expert", color: "#a855f7", label: "GQA KV-Cache" },
          { kind: "risk", color: "#f43f5e", label: "Causal Leakage Gate" },
        ],
      },
      nodes: [
        {
          id: "gqa_qkv",
          label: "Q / K / V Proj",
          sublabel: "n_q=8, n_kv=2",
          kind: "input",
          x: 20,
          y: 96,
          width: 142,
          height: 76,
          linked_section_id: "sec_3",
          tooltip: "Projects hidden states into grouped query and shared KV heads.",
        },
        {
          id: "gqa_rope",
          label: "RoPE Rotation",
          sublabel: "R_θ(m)·q, R_θ(n)·k",
          kind: "router",
          x: 210,
          y: 26,
          width: 162,
          height: 76,
          linked_section_id: "sec_1",
          tooltip: "Orthogonal rotary position encoding preserving L2 norm and offset.",
        },
        {
          id: "gqa_kv",
          label: "Shared KV-Cache",
          sublabel: "4×–8× Mem Cut",
          kind: "expert",
          x: 210,
          y: 174,
          width: 162,
          height: 76,
          linked_section_id: "sec_3",
          tooltip: "Compressed KV memory footprint scaling linearly with n_kv.",
        },
        {
          id: "gqa_tile",
          label: "Online Flash Tile",
          sublabel: "Tile B=16 LSE",
          kind: "router",
          x: 430,
          y: 26,
          width: 162,
          height: 76,
          linked_section_id: "sec_4",
          tooltip: "Exact streaming log-sum-exp attention without O(L²) HBM matrix.",
        },
        {
          id: "gqa_mask",
          label: "Causal Mask Gate",
          sublabel: "S_ij = −∞ (j>i)",
          kind: "risk",
          x: 430,
          y: 174,
          width: 162,
          height: 76,
          linked_section_id: "sec_5",
          tooltip: "Blocks future-token leakage; disabling triggers bright upper-triangle fault.",
        },
        {
          id: "gqa_out",
          label: "Verified Context O",
          sublabel: "Zero Leak · 1e−15",
          kind: "input",
          x: 648,
          y: 96,
          width: 152,
          height: 76,
          linked_section_id: "sec_2",
          tooltip: "Exact tiled output verified against naive attention and perturbation test.",
        },
      ],
      edges: [
        { source: "gqa_qkv", target: "gqa_rope", label: "Q, K", style: "solid" },
        { source: "gqa_qkv", target: "gqa_kv", label: "K, V", style: "solid" },
        { source: "gqa_rope", target: "gqa_tile", label: "Q', K'", style: "solid" },
        { source: "gqa_kv", target: "gqa_tile", label: "V_blk", style: "solid" },
        { source: "gqa_mask", target: "gqa_tile", label: "Mask", style: "dashed" },
        { source: "gqa_tile", target: "gqa_out", label: "O_flash", style: "solid" },
      ],
    },
    critic: {
      overall_score: 84,
      risk_level: "MEDIUM",
      verdict: "Numerically airtight RoPE and online tiling, but zero tolerance for causal mask misconfiguration.",
      dimensions: [
        { name: "Novelty", score: 82, max_score: 100 },
        { name: "Math Rigor", score: 94, max_score: 100 },
        { name: "Reproducibility", score: 91, max_score: 100 },
        { name: "Engineering", score: 88, max_score: 100 },
        { name: "Robustness", score: 65, max_score: 100 },
      ],
      vulnerabilities: [
        {
          id: "gqa_v1",
          severity: "CRITICAL",
          title: "Catastrophic Future-Token Leakage if Causal Mask Disabled",
          linked_section_id: "sec_5",
          evidence: "Section 5 relies on strict S_ij = −∞ masking on every off-diagonal tile boundary.",
          mechanism: "Dropping the upper-triangle mask exposes prefix states to future keys, spiking perturbation drift from 0.0 to > 0.40.",
          falsify_label: "Disable Causal Mask",
          falsify_params: { enable_causal_mask: false },
        },
        {
          id: "gqa_v2",
          severity: "HIGH",
          title: "KV-Cache Memory Savings Vanish at Full MHA (n_kv = 8)",
          linked_section_id: "sec_3",
          evidence: "Section 3 claims ≥ 2× KV-cache reduction relative to 8-head MHA.",
          mechanism: "Setting n_kv = 8 reverts GQA to uncompressed MHA (16.0 GB at 128K), breaching memory budget assertions.",
          falsify_label: "Set n_kv = 8 (MHA)",
          falsify_params: { num_kv_heads: 8, enable_causal_mask: true },
        },
        {
          id: "gqa_v3",
          severity: "LOW",
          title: "Extreme MQA Compression (n_kv = 1) Expressivity Trade-off",
          linked_section_id: "sec_3",
          evidence: "Single shared KV head maximizes memory compression (8×) while preserving numerical exactness.",
          mechanism: "Passes all numerical invariants here but can degrade multi-hop retrieval quality in full-scale pretraining.",
          falsify_label: "Test MQA (n_kv=1)",
          falsify_params: { num_kv_heads: 1, enable_causal_mask: true },
        },
      ],
    },
    paramsSpec: {
      num_kv_heads: {
        label: "KV Heads (n_kv)",
        type: "integer",
        default: 2,
        min: 1,
        max: 8,
        step: 1,
        unit: "",
      },
      enable_causal_mask: {
        label: "Causal Mask",
        type: "boolean",
        default: true,
      },
      seq_len: {
        label: "Sequence Len (L)",
        type: "integer",
        default: 64,
        min: 16,
        max: 128,
        step: 16,
        unit: "",
      },
      block_size: {
        label: "Flash Tile (B)",
        type: "integer",
        default: 16,
        min: 8,
        max: 32,
        step: 8,
        unit: "",
      },
    },
    presets: [
      {
        id: "gqa_baseline",
        label: "✓ GQA-4× Causal",
        kind: "pass",
        params: { num_kv_heads: 2, enable_causal_mask: true, seq_len: 64, block_size: 16 },
      },
      {
        id: "gqa_no_mask",
        label: "💥 Disable Causal Mask",
        kind: "fail",
        params: { num_kv_heads: 2, enable_causal_mask: false, seq_len: 64, block_size: 16 },
      },
      {
        id: "gqa_mqa",
        label: "⚡ Extreme MQA (1 KV)",
        kind: "pass",
        params: { num_kv_heads: 1, enable_causal_mask: true, seq_len: 64, block_size: 16 },
      },
    ],
  },

  {
    id: "lora_rank_collapse",
    shortLabel: "LoRA Rank",
    icon: "🧬",
    title: "LoRA-Spec: Spectral Stability, Effective Rank & Asymmetric LR Scaling",
    authors: "S. Lin, D. Kowalski, N. Okafor · Parameter-Efficient Adaptation Lab",
    venue: "ICML / NeurIPS Canonical Micro-Paper",
    year: 2025,
    domainTags: ["LoRA", "Spectral Rank", "LoRA+ LR Ratio", "Effective Entropy"],
    abstract:
      "Low-Rank Adaptation (LoRA) freezes pretrained weights W₀ and learns factorized updates ΔW = (α / r)·B·A. While rank r = 8 with asymmetric LoRA+ learning-rate scaling (η_B / η_A = 4.0) captures > 80% of target task spectral energy, over-compressing to rank r = 1 or zeroing scaling α induces severe spectral rank collapse and validation stagnation.",
    quickQueries: ["rank collapse", "spectral energy", "effective rank", "learning rate"],
    claims: [
      {
        text: "Rank r = 8 with α = 16 and η_B / η_A = 4.0 retains > 70% spectral energy and effective rank ≥ 3.0.",
        section_id: "sec_2",
      },
      {
        text: "Compressing to rank r = 1 collapses effective rank to 1.0 and stalls validation loss above 0.35.",
        section_id: "sec_5",
      },
      {
        text: "Zeroing scaling α = 0 freezes ΔW ≡ 0 and fails every spectral and convergence check.",
        section_id: "sec_5",
      },
    ],
    sections: [
      {
        section_id: "sec_1",
        title: "1. Low-Rank Delta Reparameterization",
        takeaway: "Factorizing ΔW = (α / r) · B · A reduces trainable parameters from d² to 2·d·r.",
        formulas: [
          "W' = W₀ + (α / r) · B · A,   A ∈ ℝ^{r × d},   B ∈ ℝ^{d × r}",
          "Param Ratio = (2 · r) / d   (r ≪ d)",
        ],
        content:
          "A is initialized with Gaussian scale σ₀ and B near zero so adaptation starts cleanly from pretrained W₀. The ratio α / r controls effective update magnitude independent of rank.",
        tags: ["Low-Rank", "Factorization", "Init Scale"],
      },
      {
        section_id: "sec_2",
        title: "2. Spectral Energy Retention & Top-r Subspace",
        takeaway: "Eckart-Young optimal rank-r projection captures target residual energy ∑ σ_i².",
        formulas: [
          "ρ_spec(r) = (‖ΔW_learned‖_F² − residual) / ‖ΔW*‖_F² ≥ 70%",
          "σ_k(ΔW*) ∝ k^(−0.75)   (Power-Law Task Adaptation Spectrum)",
        ],
        content:
          "Real fine-tuning weight deltas follow a heavy-tailed singular value spectrum. Rank r = 8 spans the dominant singular directions, retaining over 75% of target spectral energy during gradient optimization.",
        tags: ["Spectral Energy", "Singular Values", "Subspace Fit"],
      },
      {
        section_id: "sec_3",
        title: "3. Effective Rank via Singular Value Shannon Entropy",
        takeaway: "Shannon spectral entropy r_eff measures true non-degenerate dimensionality of ΔW.",
        formulas: [
          "r_eff(ΔW) = exp(−∑_{i=1..r} p_i · ln(p_i)),   p_i = σ_i / ∑_j σ_j",
          "Healthy Adaptation: r_eff ≥ 3.0   vs   Collapse: r_eff ≤ 1.0",
        ],
        content:
          "Nominal rank r only upper-bounds expressivity. When one singular direction dominates, effective rank collapses toward 1.0 even at larger nominal ranks. Monitoring r_eff directly diagnoses spectral degeneracy.",
        tags: ["Effective Rank", "Shannon Entropy", "Jacobi SVD"],
      },
      {
        section_id: "sec_4",
        title: "4. Asymmetric Feature Learning (LoRA+ η_B / η_A Ratio)",
        takeaway: "Setting η_B = 4 · η_A prevents feature-update imbalance between B and A.",
        formulas: [
          "η_B = λ · η_A,   λ ∈ [1.5, 8.0]   (Optimal Regime λ ≈ 4.0)",
          "λ < 1.0 ⇒ Suboptimal B-Matrix Bottleneck & Slow Convergence",
        ],
        content:
          "Infinite-width scaling analysis shows that equal learning rates on A and B cause suboptimal feature learning as width grows. Boosting B's step size relative to A accelerates convergence without inflating norm instability.",
        tags: ["LoRA+", "Asymmetric LR", "Feature Learning"],
      },
      {
        section_id: "sec_5",
        title: "5. Collapse Modes: Rank-1 Bottleneck & Zero Scaling",
        takeaway: "Rank r = 1 caps r_eff at 1.0; α = 0 annihilates ΔW completely.",
        formulas: [
          "r = 1 ⇒ r_eff = 1.00,   ρ_spec < 42% (FAIL)",
          "α = 0 ⇒ ΔW ≡ 0,   ‖ΔW‖_F = 0.00 (FAIL)",
        ],
        content:
          "Browser-native Jacobi eigendecomposition of ΔWᵀΔW after 60 alternating gradient steps explicitly surfaces both collapse regimes across the singular value spectrum and validation loss curve.",
        tags: ["Rank Collapse", "Zero Alpha", "Falsification"],
      },
    ],
    diagram: {
      title: "LoRA-Spec Spectral Adaptation & Rank-Collapse Diagnostic Graph",
      subtitle: "Click any component to jump directly to its spectral equation",
      svg_spec: {
        viewBox: "0 0 820 278",
        legend: [
          { kind: "input", color: "#38bdf8", label: "Frozen W₀ & Target" },
          { kind: "router", color: "#22d3ee", label: "Low-Rank A / B" },
          { kind: "loss", color: "#f59e0b", label: "Asymmetric LoRA+ LR" },
          { kind: "risk", color: "#f43f5e", label: "Rank Collapse Gate" },
        ],
      },
      nodes: [
        {
          id: "lora_w0",
          label: "Frozen Base W₀",
          sublabel: "ℝ^{24×24} Locked",
          kind: "input",
          x: 20,
          y: 96,
          width: 142,
          height: 76,
          linked_section_id: "sec_1",
          tooltip: "Frozen pretrained weights kept intact during parameter-efficient tuning.",
        },
        {
          id: "lora_ab",
          label: "LoRA Factors B·A",
          sublabel: "(α/r)·B·A  [r=8]",
          kind: "router",
          x: 210,
          y: 26,
          width: 162,
          height: 76,
          linked_section_id: "sec_1",
          tooltip: "Low-rank bottleneck matrices parameterized by rank r and scaling α.",
        },
        {
          id: "lora_lr",
          label: "LoRA+ LR Ratio",
          sublabel: "η_B = 4.0 · η_A",
          kind: "loss",
          x: 210,
          y: 174,
          width: 162,
          height: 76,
          linked_section_id: "sec_4",
          tooltip: "Asymmetric step-size ratio stabilizing feature learning across B and A.",
        },
        {
          id: "lora_svd",
          label: "Jacobi SVD Audit",
          sublabel: "r_eff = exp(H(σ))",
          kind: "expert",
          x: 430,
          y: 26,
          width: 162,
          height: 76,
          linked_section_id: "sec_3",
          tooltip: "Computes exact singular spectrum and effective Shannon rank in-browser.",
        },
        {
          id: "lora_collapse",
          label: "Collapse Detector",
          sublabel: "r=1 / α=0 Gate",
          kind: "risk",
          x: 430,
          y: 174,
          width: 162,
          height: 76,
          linked_section_id: "sec_5",
          tooltip: "Flags rank-1 spectral bottlenecks and zero-scaling dead adapters.",
        },
        {
          id: "lora_out",
          label: "Adapted Weight W'",
          sublabel: "ρ_spec ≥ 70%",
          kind: "input",
          x: 648,
          y: 96,
          width: 152,
          height: 76,
          linked_section_id: "sec_2",
          tooltip: "Verified low-rank update with full spectral retention and loss convergence.",
        },
      ],
      edges: [
        { source: "lora_w0", target: "lora_ab", label: "ΔW*", style: "solid" },
        { source: "lora_lr", target: "lora_ab", label: "η_B/η_A", style: "dashed" },
        { source: "lora_ab", target: "lora_svd", label: "ΔW", style: "solid" },
        { source: "lora_svd", target: "lora_collapse", label: "σ_1..r", style: "dashed" },
        { source: "lora_svd", target: "lora_out", label: "Spectrum", style: "solid" },
        { source: "lora_collapse", target: "lora_out", label: "Verdict", style: "solid" },
      ],
    },
    critic: {
      overall_score: 79,
      risk_level: "MEDIUM",
      verdict: "Clean low-rank approximation at r = 8, but highly sensitive to rank-1 bottlenecking and miscalibrated α / η ratios.",
      dimensions: [
        { name: "Novelty", score: 80, max_score: 100 },
        { name: "Math Rigor", score: 86, max_score: 100 },
        { name: "Reproducibility", score: 90, max_score: 100 },
        { name: "Engineering", score: 85, max_score: 100 },
        { name: "Robustness", score: 54, max_score: 100 },
      ],
      vulnerabilities: [
        {
          id: "lora_v1",
          severity: "CRITICAL",
          title: "Rank-1 Spectral Collapse Starves Heavy-Tailed Task Subspace",
          linked_section_id: "sec_5",
          evidence: "Section 5 proves r = 1 caps effective rank at 1.00 regardless of training steps.",
          mechanism: "Over 55% of target singular energy is discarded, preventing validation loss convergence.",
          falsify_label: "Trigger Rank-1 Collapse",
          falsify_params: { rank_r: 1, lora_alpha: 16, lr_ratio_b_to_a: 4.0 },
        },
        {
          id: "lora_v2",
          severity: "CRITICAL",
          title: "Zero Scaling (α = 0) + Inverted LR Ratio Freezes Adaptation",
          linked_section_id: "sec_5",
          evidence: "Section 1 update scale α / r vanishes identically at α = 0.",
          mechanism: "All gradients through ΔW become zero, leaving spectral energy at 0% and validation loss completely flat.",
          falsify_label: "Zero Alpha & λ=0.25",
          falsify_params: { rank_r: 8, lora_alpha: 0, lr_ratio_b_to_a: 0.25 },
        },
        {
          id: "lora_v3",
          severity: "MEDIUM",
          title: "Inverted Asymmetric Learning Rate (λ = 0.25) Slows Feature Drift",
          linked_section_id: "sec_4",
          evidence: "Section 4 requires η_B / η_A ≥ 1.5 for balanced feature updates.",
          mechanism: "Damping B's learning rate below A degrades convergence efficiency and fails asymmetric stability bounds.",
          falsify_label: "Test λ = 0.25",
          falsify_params: { rank_r: 8, lora_alpha: 16, lr_ratio_b_to_a: 0.25 },
        },
      ],
    },
    paramsSpec: {
      rank_r: {
        label: "LoRA Rank (r)",
        type: "integer",
        default: 8,
        min: 1,
        max: 24,
        step: 1,
        unit: "",
      },
      lora_alpha: {
        label: "Scaling Alpha (α)",
        type: "number",
        default: 16,
        min: 0,
        max: 64,
        step: 2,
        unit: "",
      },
      lr_ratio_b_to_a: {
        label: "LR Ratio (η_B/η_A)",
        type: "number",
        default: 4.0,
        min: 0.25,
        max: 8.0,
        step: 0.25,
        unit: "×",
      },
      init_scale: {
        label: "Init Scale (σ₀)",
        type: "number",
        default: 0.02,
        min: 0.005,
        max: 0.1,
        step: 0.005,
        unit: "",
      },
    },
    presets: [
      {
        id: "lora_baseline",
        label: "✓ Balanced (r=8)",
        kind: "pass",
        params: { rank_r: 8, lora_alpha: 16, lr_ratio_b_to_a: 4.0, init_scale: 0.02 },
      },
      {
        id: "lora_rank1",
        label: "💥 Rank-1 Collapse",
        kind: "fail",
        params: { rank_r: 1, lora_alpha: 16, lr_ratio_b_to_a: 4.0, init_scale: 0.02 },
      },
      {
        id: "lora_zero_alpha",
        label: "💥 Zero Alpha (α=0)",
        kind: "fail",
        params: { rank_r: 8, lora_alpha: 0, lr_ratio_b_to_a: 0.25, init_scale: 0.02 },
      },
    ],
  },
];

/**
 * Parse a user-pasted or uploaded Markdown/Plain-Text paper into a Paper2Bench record.
 * Automatically maps its simulation backend to the closest mathematical benchmark family
 * so custom papers remain 100% runnable inside the browser workbench.
 */
export function buildCustomPaper(title, rawText, customIndex = 1) {
  const cleanText = String(rawText || "").trim();
  const lines = cleanText.split(/\r?\n/);
  const headingLines = [];
  let currentSec = null;

  for (const line of lines) {
    const trimmed = line.trim();
    const headingMatch = trimmed.match(/^#{1,3}\s+(.+)$/);
    if (headingMatch) {
      if (currentSec) {
        headingLines.push(currentSec);
      }
      currentSec = { title: headingMatch[1].trim(), body: [] };
    } else if (trimmed) {
      if (!currentSec) {
        currentSec = { title: "1. Problem Setup & Key Claims", body: [] };
      }
      currentSec.body.push(trimmed);
    }
  }
  if (currentSec) {
    headingLines.push(currentSec);
  }

  const lower = `${title} ${cleanText}`.toLowerCase();
  let simFamily = "flash_moe_router";
  if (/attention|rope|kv[\s-]?cache|causal|flash|gqa|mqa/.test(lower)) {
    simFamily = "grouped_query_flash_attn";
  } else if (/lora|rank|singular|adapter|spectral|fine[\s-]?tun/.test(lower)) {
    simFamily = "lora_rank_collapse";
  }
  const template = PAPERS_DATA.find((p) => p.id === simFamily) || PAPERS_DATA[0];

  const finalTitle = String(title || "").trim() || (headingLines[0]?.title || `Custom Research Paper #${customIndex}`);
  const sections = (headingLines.length ? headingLines.slice(0, 6) : [{ title: "1. Excerpt", body: [cleanText] }]).map(
    (s, idx) => {
      const joined = s.body.join(" ").trim() || s.title;
      const formulaCandidates = joined.match(/[^.?!]*[=≈≤≥∑∏∇αβγθλσ][^.?]*/g) || [];
      return {
        section_id: `sec_${idx + 1}`,
        title: /^\d+\./.test(s.title) ? s.title : `${idx + 1}. ${s.title}`,
        takeaway: joined.slice(0, 130) + (joined.length > 130 ? "…" : ""),
        formulas: formulaCandidates.slice(0, 2).map((f) => f.trim().slice(0, 120)),
        content: joined,
        tags: ["Custom Paper", template.shortLabel],
      };
    }
  );

  const id = `custom_paper_${customIndex}`;
  const mappedDiagram = JSON.parse(JSON.stringify(template.diagram));
  mappedDiagram.title = `${finalTitle.slice(0, 44)} — Mapped Verification Flow`;
  mappedDiagram.nodes = mappedDiagram.nodes.map((node, i) => ({
    ...node,
    linked_section_id: sections[i % sections.length].section_id,
  }));

  const mappedCritic = JSON.parse(JSON.stringify(template.critic));
  mappedCritic.vulnerabilities = mappedCritic.vulnerabilities.map((v, i) => ({
    ...v,
    linked_section_id: sections[i % sections.length].section_id,
  }));

  return {
    id,
    simFamily,
    isCustom: true,
    shortLabel: `Custom #${customIndex}`,
    icon: "📄",
    title: finalTitle,
    authors: "User-Uploaded Research Draft · Parsed Locally in Browser",
    venue: "Custom Markdown / Text Paper",
    year: new Date().getFullYear(),
    domainTags: ["Custom Upload", ...template.domainTags.slice(0, 3)],
    abstract: (sections[0]?.content || cleanText).slice(0, 280),
    quickQueries: template.quickQueries,
    claims: sections.slice(0, 3).map((s) => ({ text: s.takeaway, section_id: s.section_id })),
    sections,
    diagram: mappedDiagram,
    critic: mappedCritic,
    paramsSpec: JSON.parse(JSON.stringify(template.paramsSpec)),
    presets: JSON.parse(JSON.stringify(template.presets)),
  };
}
