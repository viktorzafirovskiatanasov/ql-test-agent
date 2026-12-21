# Second pass: review the draft

Above is the assignment another tester got. Below is their draft. Be a critical reviewer, then return the **complete corrected answer**
in the same JSON format (all tests with their full content, the manual tests, the coverage list and the notes), not a list of remarks.

Check, with the code open (Read, Grep, Glob):

1. **Against the ticket.** Every line of the ticket is in `coverage`. A test that passes only because it repeats the code, or that would
   also pass without the change, is weak: make it check what the ticket promises, or remove it.
2. **Right expectation.** Work out by hand what the test should see. Are the column names, selectors, menu names, parameters, date formats
   and expected values really in the code or in the test data? Fix everything you cannot find.
3. **Real data.** Values and periods come from the test data. If data can be missing, the test looks for a period that has it and otherwise
   answers INCONCLUSIVE. It never reports a missing precondition as a bug.
4. **Problems found by the checker**, listed below: fix all of them.
5. **Manual tests.** Could a QA person who has not read the code follow each step? Menu path, exact names, one action per step and one
   visible expected result. No step that repeats an automated test without a reason.

Keep what is good, and keep the test ids. Do not add tests only to have more.
