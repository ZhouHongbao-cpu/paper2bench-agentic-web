# Paper2Bench — 95-Second Human Voiceover Script & Muxing Guide

> **Compliance Notice (Open Agentic Web Challenge Rules):**  
> The submitted demo video (`submission/paper2bench_demo_105s.mp4`) is **100% real Chromium browser footage** with clean human-authored cinematic caption overlays—**zero AI-generated voiceover (TTS) and zero AI avatars**.  
> If the author wants to add their own **real human microphone narration** before the Devpost deadline, read this 95-second script (~220 words, ~140 WPM natural cadence) and mux the recording in one command below.

---

## Timed English Voiceover Script (Target Duration: ~95s inside a 105s video)

### Scene 1 — Opening & Dark Workbench Panorama (`00:00 – 00:12` | ~22 words)
> "Static machine learning PDFs hide fragile assumptions. **Paper2Bench** turns papers into live, falsifiable, Open Agentic Web benchmarks—running one hundred percent natively in the browser."

*(Brief 1.0s pause while the 1440×900 dark three-column workbench settles)*

### Scene 2 — Bidirectional SVG Traceability, Logic Radar & Local Vector Search (`00:12 – 00:30` | ~38 words)
> "Here is **Flash-MoE**. Clicking any node in the interactive SVG architecture diagram laser-highlights its exact mathematical section on the left. Below, a five-axis red-team logic radar flags fragile assumptions, backed by instant client-side TF-IDF vector search."

### Scene 3 — Real Browser Numerical Repro (`PASS`) → One-Click Ablation (`FAIL`) (`00:30 – 00:50` | ~45 words)
> "Click **Run Minimal Repro**. Real browser JavaScript executes the Top-Two routing simulation—all five assertions pass, with eight balanced experts rendered on HiDPI Canvas. Now click **Ablate Aux Loss Zero**. Instantly, three assertions breach—Expert Three spikes scarlet through the capacity ceiling, falsifying the paper's claim."

### Scene 4 — Multi-Paper Verification & Irreversible SHA-256 Audit Certificate (`00:50 – 01:05` | ~36 words)
> "Switch to **GQA plus RoPE** or **LoRA Rank** to verify causal masking and spectral stability just as fast. Clicking **Sign Audit Certificate** opens an irreversible confirmation dialog and mints a deterministic SHA-256 audit record."

### Scene 5 — Embedded Open Agentic Web `#agent-app`, BYOK & Peer Site `ReproRegistry` (`01:05 – 01:28` | ~47 words)
> "Below sits the unmodified Open Agentic Web runtime powering a two-agent Neuro SAN network with seven schema-validated actions, BYOK model settings via Mozilla Otari, CRUSE rich cards, and explicit peer consent. It links bidirectionally to our independent peer site, **ReproRegistry**, sharing historical fragility baselines across open bridges."

### Scene 6 — Community Auditor (`100/100`) & Green Test Suite Closing (`01:28 – 01:45` | ~32 words)
> "Finally, we open-sourced **agentic-site-auditor**, a zero-dependency Spec zero-point-three compliance CLI scoring one hundred out of one hundred, alongside green official network checks and automated tests. Try **Paper2Bench** live today."

---

## Delivery Coaching Notes (Human Recording Tips)
- **Total word count**: ~220 words → comfortable, authoritative **138–145 WPM** over 95 seconds, leaving clean breathing room on the opening title card (`00:00–00:03`) and closing URL card (`01:40–01:45`).
- **Pacing anchor**: Let the visual flip from emerald **`ALL PASS (5/5)`** to scarlet **`FAIL (3/5 Breached)`** at `00:42` land with a crisp 0.5-second beat right before saying *"Instantly, three assertions breach..."*.
- **Recording format**: Record in mono or stereo 48 kHz WAV or M4A (e.g., Windows Sound Recorder / Audacity) and save as `submission/human_voiceover.wav` (or `.m4a`).

---

## One-Command Audio Muxing (Windows PowerShell)

Use the `ffmpeg` binary already bundled with Python `imageio_ffmpeg` (or system `ffmpeg` if installed) to mux your real human voiceover onto `submission/paper2bench_demo_105s.mp4` without re-encoding video frames (lossless video copy + 192 kbps AAC audio, YouTube-ready):

```powershell
# 1. Locate bundled ffmpeg via Python imageio_ffmpeg
$FFMPEG = python -c "import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())"

# 2. Mux your real human voiceover onto the 1080p H.264 MP4 (video stream copied losslessly)
& $FFMPEG -y `
  -i "submission\paper2bench_demo_105s.mp4" `
  -i "submission\human_voiceover.wav" `
  -map 0:v:0 -map 1:a:0 `
  -c:v copy `
  -c:a aac -b:a 192k -ar 48000 `
  -movflags +faststart `
  -shortest `
  "submission\paper2bench_demo_105s_narrated.mp4"
```

### Optional: Verify Final Duration & Streams (Must Be < 120s for Devpost)
```powershell
& $FFMPEG -i "submission\paper2bench_demo_105s_narrated.mp4" 2>&1 | Select-String "Duration:|Stream"
```
