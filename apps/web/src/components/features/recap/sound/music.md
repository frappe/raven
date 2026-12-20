# The recap's music

`sections/` holds 13 looping sections, one for each sheet and a second for the people sheet's answer: `<sheet id>.mp3` and `people-answer.mp3`.

Every section is at 84 bpm in F major and loops over 16 beats (11.43 s), so a section can take over from any other at the same place in the loop: the player crossfades them over one beat and the bar carries on. A file is 0.1 s of lead, the loop, and 0.1 s of tail: the lead is the end of the loop and the tail its start. The player loops between the two (`beats.ts`), so a decoder's padding never lands in the loop.

The music is the project's own. It is written as a Python score and rendered through the FluidR3 GM soundfont (MIT licence). The score and the soundfont are kept outside the repository. The files are mono MP3 at 48 kbps, which measures as close to the render as stereo at 96 kbps at half the size.

Two sections, `people-answer` and `finale`, open with a livelier pass that is heard once: their files hold that opening, as long as the loop, between the lead and the loop. The player starts them from their top on the next beat instead of joining them in place (`hasOpening` in `sections.ts`).

To change a section, replace its file by name. Keep the tempo, the key, the 16-beat loop and the lead and tail. A section without an opening can be joined at any point, so it should make sense from any bar.
