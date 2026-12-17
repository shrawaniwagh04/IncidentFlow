# Session 10: CLAUDE.md module review rule

- Session ID: 02bdbb11-efee-462f-b7a9-98ab73de25af
- Started (UTC): 2026-12-17T11:34:16.007Z

## User

add on rule in the claude md that after every module is build then do the code review , performace review , and go through the the test cases and commmit the changes after each module

- _tool: Edit_ /Users/coditas/Desktop/Incident Flow/IncidentFlow/CLAUDE.md
## Claude

I added rule 5 to the working rules in [CLAUDE.md](CLAUDE.md). After each module is built, Claude must:

- Run the `code-quality-review` and `performance-review` skills on the module's code.
- Go through every TC-n in the module's `test.md` and confirm each is covered and passing.
- Fix what the reviews find.
- Commit (and push, per rule 4) once per module, only after the reviews and the test walkthrough are done.

I didn't run any of these steps; this only changes the rules file.

