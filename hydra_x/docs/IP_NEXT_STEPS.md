# IP Next Steps — Action Checklist

**I am not a patent agent or attorney, and nothing here is legal advice.**
This is a practical checklist of the steps that actually require one,
written so you know what to go get professional help for and roughly why.

## Before anything else

- [ ] **Do not make the `codeXcreators/ares-x` GitHub repo public.** It is
  currently private — confirmed as of this session. Keep it that way.
- [ ] **Do not demo, present, publish, or post about the HYDRA-X / HSN
  architecture publicly** (including partial descriptions — "we built a
  swarm decision system with a safety shield" is enough to count as
  disclosure in some interpretations) until a patent agent has advised you
  either (a) you've filed a provisional application, or (b) it's genuinely
  fine to disclose.
- [ ] **Don't add new collaborators to the repo, or discuss implementation
  details with anyone outside the existing team**, without at least a
  verbal/written confidentiality understanding. If this is a
  university/Techfest context, check whether judges, mentors, or
  competition organizers are bound by any NDA — often they are not.

## Finding a patent agent/attorney

- [ ] If you're affiliated with a university (the Techfest/IIT Bombay
  context suggests you might be), check whether your institution has a
  **technology transfer office (TTO)** or innovation/IP cell — many Indian
  institutions do, and they often provide free or subsidized initial
  patent-agent consultations for student projects, plus guidance on
  institutional IP ownership rules (this matters: your institution may have
  a claim on IP developed using its resources/course credit — check this
  *before* assuming the team owns it outright).
- [ ] If no institutional route exists, look for a **registered patent
  agent** with the Indian Patent Office (search the official IPO agent
  registry) with software/robotics experience, specifically for a Patents
  Act, 1970 filing — note India has historically restricted software
  patents (Section 3(k)) unless the claim is tied to a specific technical
  effect/hardware improvement, which is relevant here since this system
  does have real hardware-adjacent claims (robot coordination, sensor
  fusion) that may fare better than a pure-software claim.
- [ ] If commercialization outside India is plausible, ask the same
  agent/attorney about PCT (Patent Cooperation Treaty) filing strategy and
  timing — this affects how soon after an Indian provisional filing you'd
  need to file internationally.

## What to bring to that first meeting

- [ ] `hydra_x/docs/INVENTION_DISCLOSURE.md` (this repo).
- [ ] The filled-in inventor list and contribution notes (see that
  document's section 10 — do this before the meeting if you can).
- [ ] Any dated evidence of when each idea was conceived (notes, chat logs,
  whiteboard photos, earlier drafts) — the more contemporaneous the better.
- [ ] A clear answer to: who is the intended assignee (the team personally?
  a company you plan to form? your institution, per its IP policy)?
- [ ] A clear answer to: what's the actual commercialization plan, if any —
  this changes whether a patent is even the right instrument (vs. trade
  secret, which might suit the training-data/weights side of this project
  better than the architecture side).

## Technical work that would strengthen a future filing

(Engineering tasks, not legal ones — these are things I can help with
directly if you want them done before meeting a patent professional.)

- [ ] **Ablation studies** (spec section 59): remove TWE, remove SGN,
  remove CMF, remove task assignment, remove the safety shield, one at a
  time, and re-measure mission/decision/safety metrics. This is exactly the
  kind of evidence that supports a non-obviousness argument ("component X
  measurably matters, here's the number"), and examiners/attorneys will
  ask for it in substance even if not in this exact form.
- [ ] A clean, reproducible benchmark run (same scenario seeds, documented
  hyperparameters) that can be cited as "as of filing date, the system
  achieved X" — useful both for the disclosure and for any later licensing
  conversation.
- [ ] Decide whether the trained model *weights* themselves (as opposed to
  the architecture/method) are better protected as a trade secret than
  disclosed in a patent — patents require public disclosure of how the
  invention works; trade secrets don't, but offer no protection if someone
  independently re-derives it. A patent professional can advise on this
  split for your specific situation.
