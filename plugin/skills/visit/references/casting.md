# Casting (Full-Lifecycle & Grounded Personas)

A persona earns its seat only when it can plausibly surprise you. Ground casts in real customer transcripts, support tickets, or session notes whenever available ([Park et al., 2024](https://arxiv.org/abs/2411.10109)).

## Four Lifecycle Archetypes (Axis B — All Under Axis A Developer Blindness)
1. **`cold_stranger` (Day 0):** Never used this product. Strip every coined house word from their brief.
2. **`returning_user` (Day 7 / Day 30):** Returning with faded episodic memory + persistent procedural habits and trust residue compiled via `context_decay`, paired with a restored state snapshot. Strip only *newly shipped* terms.
3. **`logged_in_operator`:** Authenticated daily user (`owner`, `admin`, `editor`, `viewer`, `guest`) working inside a populated, cluttered workspace (`seeded_realistic`) with real permissions.
4. **`power_user`:** Domain specialist or competitor migrant (e.g., Linear/Figma/Excel/AWS veteran) with rigid shortcut expectations (`Cmd+K`, `Esc`, bulk ops, instant sort) and low tolerance for click-tax or hand-holding.

## Spread for Behavioral Diversity (Maximizing $N_{\text{eff}}$)
- **Lifecycle & role:** Mix cold-start, returning, operator, and power-user perspectives.
- **Model family:** Assign distinct VLM families across personas when available so single-model mode collapse ($\rho$) does not shrink effective sample size.
- **Perception & motor:** Include realistic needs (`cvd: "deuteranopia"`, `glare: true`, `zoom_scale: 2`, `eyes: "blind_screen_reader"`, `hand: "hurried"` on phone, `hand: "tremor"`, or `hand: "keyboard_only"`).
- **Patience (1–6), risk aversion, taste anchors:** Give concrete objects/apps they love and hate — never write "values good design".

## Stage-Enforced Cognitive Sidecar (Director Only — Never Paste Numbers into Brief)
Store beside each cast member in `~/.user-stage/context/casts/<name>.md`:
```yaml
lifecycle: logged_in_operator
role: admin
surface: web
device: desktop
eyes: skims # skims | sharp | blind_screen_reader
hand: steady # steady | hurried | tremor | keyboard_only
patience: 3
wander: 0.35
interrupt_at: 5
perception: { cvd: deuteranopia, cvd_severity: 0.8, glare: false, zoom_scale: 1 }
cognitive:
  working_memory_slots: 3
  satisficing_threshold: medium
  risk_aversion: high
  rival_tool_schemas: ["Expects Esc to cancel without losing draft", "Expects Cmd+K quick search"]
```

Keep each visitor's actual brief under 300 words, second person, concrete errand, and include their visitor name + private `token` returned by `open`.
