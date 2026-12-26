// A deploy workflow to fill in. It only starts by hand, and stops unless GitHub asks a person for approval first.
import { CHECKOUT, RUNNER } from "./pins.js";

export const deployWorkflow = (base) => `# Deploys ${base} to production. Started by hand: Actions > Deploy > Run workflow.
# Before the first use: Settings > Environments > New environment "production" > Required reviewers.
name: Deploy

on:
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: deploy-production
  cancel-in-progress: false # never stop halfway

defaults:
  run:
    shell: bash

jobs:
  # GitHub creates a missing environment by itself, without any protection. So look before using it.
  approval-is-set-up:
    runs-on: ${RUNNER}
    timeout-minutes: 5
    permissions:
      actions: read
    steps:
      - name: "Only ${base}, and only with a required reviewer"
        env:
          GH_TOKEN: \${{ github.token }}
        run: |
          if [ "$GITHUB_REF" != "refs/heads/${base}" ]; then
            echo "::error::Only ${base} can be deployed."
            exit 1
          fi
          reviewers=$(gh api "repos/$GITHUB_REPOSITORY/environments/production" --jq '[.protection_rules[] | select(.type == "required_reviewers")] | length') || reviewers=0
          if [ "$reviewers" = "0" ]; then
            echo "::error::The environment production does not exist or has no required reviewers."
            exit 1
          fi

  deploy:
    needs: approval-is-set-up
    runs-on: ${RUNNER}
    timeout-minutes: 30
    environment: production # waits here until a reviewer approves
    steps:
      - uses: ${CHECKOUT}
        with:
          persist-credentials: false
      - name: "Deploy"
        # Replace this with the real commands. Keep secrets in the environment "production", not in this file.
        run: |
          echo "::error::No deploy command has been written yet."
          exit 1
`;
