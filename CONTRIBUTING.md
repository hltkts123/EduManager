# Contributing to EduManager

Thank you for your interest in contributing to EduManager, an open-source management system for tutoring centres and classes. Contributions of all sizes are welcome, from fixing a typo to improving a feature.

## Reporting bugs

Please open a GitHub issue using the bug report template. Describe what happened, what you expected, and the steps to reproduce the problem. Use demo or anonymised data only.

## Suggesting features

Please open a GitHub issue using the feature request template. Explain the problem you want to solve, who it helps, and how you imagine it working.

## Making changes

1. Fork the repository.
2. Create a branch for your change.
3. Make your change, keeping it focused on one topic.
4. Run the relevant tests (see below).
5. Open a pull request describing what changed and why. Include screenshots if you changed the user interface.

## Protecting real data

Never commit real data, secrets, `.env` files, passwords, tokens, or information about real students or teachers. Use demo data in code, tests, screenshots, and issues.

## Running tests

See the README for setup instructions. Before opening a pull request, run the tests relevant to the part you changed. The README documents, among others:

- Backend: `pytest -q` (from the `backend` directory)
- Frontend: `npm run lint` and `npm run build` (from the `frontend` directory)

## Licence

By contributing, you agree that your contributions will be licensed under the MIT License (see `LICENSE`).
