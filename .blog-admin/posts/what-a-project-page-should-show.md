# Anthropic’s “Rug Pull” Made Me Rethink My Codex Setup

A few days ago, I was thinking about asking three Codex agents to design the same feature independently.

My first concern was whether I’d burn through my weekly limit just to get the same answer three times.

Then I read Anthropic’s announcement about Claude and started wondering about the opposite problem.

**What if it works so well that I start building everything this way?**

## How long would I spend debugging my prompt?

On 18 December 2026, [Anthropic announced](https://www.anthropic.com/news/expanding-safeguards-ai-research) that its newest public models would block research on pretraining large language models (LLMs). Its internal research models are exempt. Anthropic says it can better control how discoveries made in-house are used.

The company says the new research restrictions don’t target everyday coding. When a request gets blocked, [Claude can switch to an earlier model](https://www.anthropic.com/claude-opus-5-6-and-sonnet-5-6).

What stuck with me was a detail about June. Anthropic acknowledged that an earlier safeguard had weakened some of Claude’s answers without telling users when it happened. The company said it quickly changed the safeguard so users could see when Claude switched to an earlier model.

If my coding agent starts giving me worse answers, my first instinct is to check what I gave it. Did I leave out a file? Did I give two agents conflicting instructions?

I could spend hours trying to fix something I never broke.

That’s what feels like a rug pull to me. And as someone who uses Codex, I think I’d be kidding myself if I treated this as a problem unique to Anthropic.

## What does my subscription actually buy me?

A service can have perfect uptime and still stop being useful to me.

In April, [Anthropic told subscribers](https://www.theverge.com/ai-artificial-intelligence/907074/anthropic-openclaw-claude-subscription-ban) they’d have to pay separately to use Claude through OpenClaw starting the next day. You could run the agent on your own computer and still have someone else change the cost of running it overnight.

The data side bothers me too. Both [Claude Code](https://privacy.claude.com/en/articles/10023580-is-my-data-used-for-model-training) and [Codex](https://help.openai.com/en/articles/5722486-how-your-data-is-used-to-improve-model-performance) give people on personal plans a say in whether their coding sessions are used for training. If I choose to share mine, my corrections could help improve a tool I might eventually get priced out of.

The more useful those three agents become, the harder it gets to walk away. If I spend six months getting them to work well together and my provider halves my weekly allowance, how much of that work can I take with me?

## Why software engineers should invest in their own AI agents

What I’d hate to lose is everything I figured out over those six months.

How much context does each agent actually need? When is it worth getting a second opinion? Which decisions am I comfortable letting an agent make on its own?

It takes time to get those answers right. And if I’m going to spend that time, I want the work to carry over to whatever model I use next.

That’s why I think software engineers who rely on AI every day should invest in their own local agent architecture. I’d start by keeping the instructions, project history and tests in my repo, along with the code that decides how the agents divide up the work. That way, I can change models without having to redesign the whole workflow.

But there’s a difference between being able to switch providers and being able to work without one.

That’s where running the model itself on my machine becomes worth the investment. I can keep a version that works for me, test new models against it and decide when to upgrade. I also get to choose which tasks are worth sending to the cloud and which parts of my code stay on my machine.

I’d still pay for Codex if it saved me enough time. I want to be able to make that decision every month.

## My bet on the future of software engineering

I think ARM-based machines like the Mac mini will be a big part of this. What excites me about Apple silicon is [how the CPU and GPU share memory](https://developer.apple.com/videos/play/wwdc2025/298/). Even the [2024 M4 Pro Mac mini](https://support.apple.com/en-au/121555) could be configured with 64 GB of unified memory. Sharing that pool gives the GPU room to work with larger models on a machine small enough to sit under my monitor.

Of course, fitting a model into memory tells me very little about how long I’ll wait for three useful answers. And as a student, I’d have a hard time justifying an expensive computer if a subscription got me better results for less.

My bet is that local LLMs will become the default for a lot of everyday software engineering, even if the smartest models stay in the cloud. A local model only has to be good enough at the jobs I keep giving it.

I still want to try the three-agent setup. I just want to be able to cancel my subscription on Friday, open my laptop on Saturday and still have three agents disagree with each other.