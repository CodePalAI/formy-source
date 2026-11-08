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

export function workflowStepCommand(body: string, name: string) {
  const command = workflowStep(body, name).match(/        run: \|\n((?:          .*\n|\n)+)/)?.[1]
  if (!command) throw new Error(`Missing workflow shell step: ${name}`)
  return command.replace(/^          /gm, '')
}
