export function workflowJob(workflow: string, name: string) {
  const body = workflow.split(`\n  ${name}:\n`)[1]
  if (!body) throw new Error(`Missing workflow job: ${name}`)
  return body.split(/\n  [a-z][a-z-]*:\n/)[0]
}

export function workflowStep(body: string, name: string) {
  const step = body.split(`      - name: ${name}\n`)[1]?.split(/\n      - /)[0]
  if (!step) throw new Error(`Missing workflow step: ${name}`)
  return step
}

// A job's first checkout attempt is the one step in formy-ci.yml that may
// fail, because "Checkout (retry)" follows it with no such allowance
// (ci-setup-steps.test.ts). Checks that forbid `continue-on-error` in a job,
// or in a run of jobs, read it through this.
export function withoutCheckoutAttempt(jobs: string) {
  return jobs.replace(/^( {6}- name: Checkout\n {8}id: checkout\n) {8}continue-on-error: true\n/gm, '$1')
}

export function workflowStepCommand(body: string, name: string) {
  const command = workflowStep(body, name).match(/        run: \|\n((?:          .*\n|\n)+)/)?.[1]
  if (!command) throw new Error(`Missing workflow shell step: ${name}`)
  return command.replace(/^          /gm, '')
}
