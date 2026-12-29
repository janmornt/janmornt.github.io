As a first-year Computer Science student, one of my biggest concerns about the rapid development of AI is how easily I could graduate knowing how to build software without fully understanding how to engineer it.

I use Codex almost every day. And the more capable it becomes, the more tempting it is to delegate the very problems I should be learning to solve.

At the same time, I think there's an opportunity that students like myself could take advantage of.

What if I could use AI to simulate the experience of working within a software engineering team, even when I'm developing a personal project alone?

This led me to design an agentic architecture consisting of two separate teams, each composed of specialised AI agents with their own responsibilities, limitations and review processes.

## The GitHub Team

The first team is responsible for investigating issues and preparing implementation plans before development begins.

I wanted to introduce a process that would force me to think more critically about the problems I'm trying to solve before jumping straight into implementation.

![GitHub team workflow showing how bug reports and feature requests become issue and implementation reports](/blog/images/fdda41b245d3650933df3dd2273e89f0712c66a1178eda76fb84c59e06907e6d.png)

### Issue investigation

Whenever I encounter a potential bug, I'm responsible for describing the problem, explaining the expected behaviour and providing instructions to reproduce it.

The QA Engineer then attempts to reproduce the issue, while the Analyst investigates its root cause.

One design decision I particularly wanted to incorporate was having two independently proposed solutions.

- The Solution Architect proposes a technical solution based on the root cause.
- I propose my own solution from the user's perspective.

Both proposals must undergo validation before being included in the final issue report.

This gives me an opportunity to compare my own reasoning against an alternative approach and understand where my assumptions might be wrong.

### Implementation planning

For new features, I'm responsible for defining what I want to build, how it should behave and its priority.

The QA Engineer identifies potential gaps in my requirements, affected components, possible regressions and implementation complexity.

The resulting report is then passed to the Software Engineering Team.

## The Software Engineering Team

This is where most of the technical decision-making and development takes place.

![Software engineering team workflow from report through planning, implementation, testing and human approval to merge](/blog/images/6cae218b392f28d8a4d9594872c5df7b1a59c116a8b58fec7569ae414a10e8da.png)

The team reviews the report, investigates the supporting evidence and determines whether further clarification is necessary.

The Solution Architect then presents revised solutions and alternatives, while the Planner breaks the selected approach into smaller technical tasks.

However, there's one role in this architecture that I've deliberately reserved for myself.

**The programmer.**

I'm responsible for implementing the solution, understanding the existing codebase and testing my changes before submitting them for review.

The QA Engineer and Reviewer can challenge my implementation, identify potential regressions and request changes. Any newly discovered issues can be documented and investigated separately.

Ultimately, I retain responsibility for deciding whether the changes are ready to be merged.

## Am I still vibe coding?

While designing this architecture, I realised something.

I could write every single line of code myself and still become overly dependent on AI.

If an agent identifies the problem, determines its root cause, designs the solution and breaks it down into individual programming tasks, how much problem-solving am I actually doing?

This is something I intend to address by introducing a few constraints.

- I must attempt to solve a problem before requesting a proposed solution.
- I must be able to justify my architectural decisions.
- Agents should provide progressively more detailed assistance when I'm stuck.
- I must understand and explain every change before approving it.

These constraints will inevitably slow down development. As a student, that's a trade-off I'm willing to make.

## Can AI actually teach me how to work in a team?

There are obvious limitations to this approach.

AI agents cannot fully replicate the experience of working with people who have their own opinions, competing priorities, deadlines and personalities.

There's also the question of whether introducing multiple specialised agents creates unnecessary complexity for relatively simple projects.

These are things I intend to explore as I implement and refine this architecture.

For now, I'm interested in whether regularly practising requirements analysis, technical communication, code reviews and architectural decision-making could better prepare me for working in an actual software engineering team.

And perhaps the best way to measure whether this experiment succeeds is to occasionally turn off every agent and see how much I can accomplish on my own.