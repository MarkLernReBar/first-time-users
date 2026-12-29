# Where Simulated Users Fall Short — And What User Stage Does

Empirical benchmarks — including [Zhong et al. (arXiv:2512.03568)](https://arxiv.org/abs/2512.03568), [Lost in Simulation (ICLR 2026, arXiv:2601.17087)](https://arxiv.org/abs/2601.17087), [The Chameleon's Limit (arXiv:2604.24698)](https://arxiv.org/abs/2604.24698), and [PlantedUX (arXiv:2612.36825)](https://arxiv.org/abs/2612.36825) — prove that naive LLM testers finish nearly every task while missing 70% of real defects.

| Human Reality | Naive LLM Tester | What User Stage Enforces | What You Still Do |
|---|---|---|---|
| Give up on dead ends & friction | Push through to 100% completion | OCC/Scherer + Kano appraisal state machine & patience exhaustion | Never report synthetic finish rate as a funnel forecast |
| Pick wrong controls when unsure | Always pick highest-probability target | `wander` redirects unsure hands; `guessing`/`lost` logged | Walk the road not taken on top doubts |
| See only a sharp fovea | Read every pixel & hidden DOM label | Non-recoverable 3-ring foveation + UI saliency/IOR + pixel-only MCP | Check blind screen-reader mode separately (`eyes: "blind_screen_reader"`) |
| Miss small targets & phone corners | Exact pixel clicks | Fitts's Law width dispersion, thumb zones, `tremor`, mobile soft-keyboard overlay | Flag targets `<44pt` on mobile |
| Forget earlier screens after interruptions | Perfect context recall | Bounded working memory + real `interrupt_at` subagent reset + `context_decay` | Test returning journeys with Day 7/30 snapshots |
| Act fast via System 1 | Over-deliberate (Level-3 think-aloud) | Lightweight System-1 `auto` mode + post-exit `recall` clips | Interview exiting visitors on top friction clips |
| Sound polite despite broken UX | Polite filler & same-model echo | Cross-family dual listeners, Krippendorff's `α`, Behavioral-Verbal Divergence audit | Inspect `polite_masking` flags & `N_eff` collapse warnings |
| Willingness to pay & cultural fit | Kind guesses | Stratified `calibration.json` warns where precision is low | Always end with 3–5 concrete questions for real users & run `reality-check` |
