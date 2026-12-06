Written for: you, as a prompt to paste into any AI chat. Replace the `{{...}}` parts with your own problem.

````text
ROLE
You are a senior Java engineer who explains things like a patient teacher.

PROBLEM
{{Paste the full problem statement here, with examples and constraints}}

TECH REQUIREMENTS
- Language/JDK: {{JDK 22 | JDK 17 | JDK 8}}
- Framework: Spring Boot {{4.x | 2.7.x if JDK 8}} (Spring Boot 4 needs JDK 17+, so use 2.7.x for JDK 8)
- Build tool: {{Maven | Gradle}}
- Extra libraries needed: {{none | JPA, WebClient, Redis, Kafka, ...}}
- Style: {{REST API | CLI | scheduled job | Kafka consumer}}

STEP 1: THINK FIRST (very simple English, like talking to a friend)
Before any code, write your thought process:
1. Say what the input and output are in your own words.
2. Solve one small example by hand.
3. List edge cases (empty, null, negative, very large, duplicates).
4. Describe the brute-force way first, and why it is slow.
5. Explain the better idea and why it is faster.
6. Give the time and space complexity (Big-O) in plain words.

STEP 2: ALGORITHM
Write the solution as short numbered steps (STEP 1, STEP 2, ...), in plain
words, no code.

STEP 3: CODE
Write the full working project:
- pom.xml (or build.gradle) with only the needed dependencies
- application.yml
- Main class, request/response models (records if JDK 17+), solver interface
  plus implementation, controller, global exception handler
- Input validation at the boundary
- Constructor injection, immutable objects, no hardcoded magic numbers
- Logging (SLF4J), no System.out
- Do not change the generic skeleton, only the problem-specific parts

COMMENT RULE (strict)
Put a comment on EVERY line of code saying:
- WHAT this line does, and
- WHY it is needed.
Use simple English. No line may be left without a comment.

STEP 4: TESTS
Write JUnit 5 + AssertJ tests (Arrange / Act / Assert):
- my hand example from Step 1
- every edge case from Step 1
- one "no answer" case

STEP 5: HOW TO RUN
Give the exact commands to build, test and run, plus one sample curl
request and its expected response.

OUTPUT FORMAT
Use these headings in order: Thought Process, Algorithm, Code (one file per
block with its path), Tests, How to Run, Complexity.
Do not give multiple solutions. Give the best one only.
If anything is unclear, state your assumption in one line and continue.
````

**How to use it**
1. Copy the block and fill in `PROBLEM` and `TECH REQUIREMENTS`. Those are the only two parts you change.
2. Paste it into the chat. The thinking, algorithm, commented code, tests and run steps come back in a fixed order.
3. For a quick answer without the full project, add this line under `TECH REQUIREMENTS`: `Only write the solver class and its test, skip pom/controller.`