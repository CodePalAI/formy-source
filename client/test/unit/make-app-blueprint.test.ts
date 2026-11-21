import { describe, expect, it } from "vitest"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { strict as assert } from "node:assert"
import { createContext, runInContext } from "node:vm"

const appRoot = resolve(__dirname, "../../../integrations/make")

function stripJsonComments(source: string): string {
  return source.replace(
    /"(?:[^"\\]|\\.)*"|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,
    (match) => (match.startsWith('"') ? match : "")
  )
}

function readJsonc(relativePath: string): any {
  return JSON.parse(stripJsonComments(readFileSync(join(appRoot, relativePath), "utf8")))
}

function listFiles(extension: string, dir = appRoot, found: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) listFiles(extension, full, found)
    else if (entry.name.endsWith(extension)) found.push(full)
  }
  return found
}

const listJsonFiles = () => listFiles(".json")

const app = readJsonc("makecomapp.json")
const modules: Record<string, any> = app.components.module
const rpcs: Record<string, any> = app.components.rpc
const functions: Record<string, any> = app.components.function

// The label Make's app-visibility guide gives a component a published app can
// no longer delete: hidden, and marked so nobody picks it up again.
const doNotUse = "[DO NOT USE] "

// Make's `iml.parseDate` (moment) for the one format the app's functions use,
// so their tests run here as they do in the Make Apps extension.
const PAID_AT_FORMAT = "YYYY-MM-DDTHH:mm:ss.SSSSSSZ"
function parseDate(text: string, format: string): Date {
  assert.equal(format, PAID_AT_FORMAT)
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?Z$/.exec(text)
  assert.ok(match, `not a UTC ISO 8601 date: ${text}`)
  const [, year, month, day, hour, minute, second, fraction = "0"] = match
  return new Date(Date.UTC(+year, +month - 1, +day, +hour, +minute, +second, Math.floor(Number(`0.${fraction}`) * 1000)))
}

// Runs one function's Make test file the way the Make Apps extension does: in
// a sandbox with `assert`, `it`, and every function of the app under `iml`.
function runFunctionTests(name: string): { passed: string[]; failed: string[] } {
  const passed: string[] = []
  const failed: string[] = []
  const sandbox = createContext({
    assert,
    iml: { parseDate },
    it: (title: string, test: () => void) => {
      try {
        test()
        passed.push(title)
      } catch (error) {
        failed.push(`${title}: ${error}`)
      }
    },
  })
  for (const [functionName, fn] of Object.entries(functions)) {
    const code = readFileSync(join(appRoot, fn.codeFiles.code), "utf8")
    runInContext(`iml[${JSON.stringify(functionName)}] = function (...args) { return (${code}).apply(this, args) };`, sandbox)
  }
  runInContext(
    `const ${name} = iml.${name};\n${readFileSync(join(appRoot, functions[name].codeFiles.test), "utf8")}`,
    sandbox
  )
  return { passed, failed }
}

describe("Make app blueprint", () => {
  it("parses every definition file as JSONC", () => {
    const files = listJsonFiles()
    expect(files.length).toBeGreaterThan(20)

    for (const file of files) {
      expect(() => JSON.parse(stripJsonComments(readFileSync(file, "utf8"))), file).not.toThrow()
    }
  })

  it("points every declared code file at a file that exists", () => {
    const declared: string[] = Object.values(app.generalCodeFiles).filter(
      (value): value is string => typeof value === "string"
    )

    for (const group of Object.values(app.components) as Record<string, any>[]) {
      for (const component of Object.values(group)) {
        declared.push(...Object.values(component.codeFiles ?? {}).filter((v): v is string => typeof v === "string"))
      }
    }

    for (const relativePath of declared) {
      expect(existsSync(join(appRoot, relativePath)), relativePath).toBe(true)
    }
  })

  it("leaves no definition file undeclared", () => {
    const declared = new Set<string>()
    for (const group of Object.values(app.components) as Record<string, any>[]) {
      for (const component of Object.values(group)) {
        for (const path of Object.values(component.codeFiles ?? {})) {
          if (typeof path === "string") declared.add(join(appRoot, path))
        }
      }
    }
    for (const value of Object.values(app.generalCodeFiles)) {
      if (typeof value === "string") declared.add(join(appRoot, value))
    }

    const orphans = [...listJsonFiles(), ...listFiles(".js")]
      .filter((file) => file !== join(appRoot, "makecomapp.json"))
      .filter((file) => !declared.has(file))

    expect(orphans).toEqual([])
  })

  // Make's review prerequisites make an interface mandatory on every module.
  it("gives every module an interface", () => {
    for (const [name, module] of Object.entries(modules)) {
      expect(module.codeFiles?.interface, name).toBeTruthy()
    }
  })

  // Same list: search modules, trigger modules and RPCs need a limit.
  it("gives every search module a Limit parameter, last in the list", () => {
    for (const [name, module] of Object.entries(modules)) {
      if (module.moduleType !== "search") continue

      const params = readJsonc(module.codeFiles.mappableParams)
      const last = params[params.length - 1]
      expect(last?.name, name).toBe("limit")
      expect(last?.type, name).toBe("uinteger")
    }
  })

  it("caps every RPC response", () => {
    for (const [name, rpc] of Object.entries(rpcs)) {
      const communication = readJsonc(rpc.codeFiles.communication)
      expect(typeof communication.response?.limit, name).toBe("number")
    }
  })

  it("binds every module and RPC to the API key connection", () => {
    for (const [name, component] of Object.entries({ ...modules, ...rpcs })) {
      expect(component.connection, name).toBe("apiKey")
    }
  })

  // A universal module that accepts an absolute URL lets a scenario aim the
  // authorized request at any host and collect the user's token. Make rejects
  // the app for it, and it would be a real vulnerability if it shipped.
  it("never lets the universal module leave the Formy origin", () => {
    const universal = Object.entries(modules).find(([, m]) => m.moduleType === "universal")
    expect(universal).toBeDefined()

    const [, module] = universal!
    const communication = readJsonc(module.codeFiles.communication)

    // The origin must be a literal prefix, with the user's value appended to
    // it — never the whole URL.
    expect(communication.url).toMatch(/^https:\/\/formy\.co\.il\/api\//)
    expect(communication.url).not.toMatch(/^\s*\{\{/)

    const params = readJsonc(module.codeFiles.mappableParams)
    const urlParam = params.find((param: any) => param.name === "url")
    expect(urlParam?.help ?? "").toMatch(/relative/i)
  })

  it("keeps module labels in sentence case", () => {
    const allowedCapitals = new Set(["API", "Formy"])

    for (const [name, module] of Object.entries(modules)) {
      const words = String(module.label).replace(doNotUse, "").split(" ")
      expect(words[0]?.[0], name).toBe(words[0]?.[0]?.toUpperCase())

      const titleCased = words
        .slice(1)
        .filter((word) => /^[A-Z]/.test(word) && !allowedCapitals.has(word))
      expect(titleCased, `${name} label should be sentence case`).toEqual([])
    }
  })

  it("ends every module description with a full stop", () => {
    for (const [name, module] of Object.entries(modules)) {
      expect(module.description, name).toMatch(/\.$/)
    }
  })

  // Make's guidance asks for groups once an app passes ten modules, but its
  // review of this app on 2026-10-23 asked for them at five.
  it("puts every module in exactly one group", () => {
    expect(app.generalCodeFiles.groups).toBe("general/groups.json")
    const groups: { label: string; modules: string[] }[] = readJsonc(app.generalCodeFiles.groups)

    for (const group of groups) {
      expect(group.label).toBeTruthy()
      expect(group.modules.length, group.label).toBeGreaterThan(0)
    }
    expect(groups.flatMap((group) => group.modules).sort()).toEqual(Object.keys(modules).sort())
  })

  // The trigger's answers are declared from the watched form's own fields, so
  // they can be mapped before the first submission. Without a form id the RPC
  // must not call Formy at all, or the trigger shows a 404 for a form called "".
  it("declares the trigger's answers from the form's fields, and only once a form is known", () => {
    const trigger = Object.values(modules).find((m) => m.moduleType === "instant_trigger")
    const items: unknown[] = readJsonc(trigger.codeFiles.interface)

    expect(items.filter((item) => item === "rpc://getAnswersInterface")).toHaveLength(1)
    expect(items.some((item: any) => item?.name === "data")).toBe(false)

    const communication = readJsonc(rpcs.getAnswersInterface.codeFiles.communication)
    expect(communication.condition).toBeTruthy()
    expect(communication.url).toMatch(/^\/external\/forms\/\{\{.+\}\}\/fields$/)
  })

  // Formy sends `paid_at` as ISO 8601 text, so every interface that types it
  // as a date needs an output that parses it (Make's AppBot review,
  // 2026-11-18). `withParsedPayment` does that, and adds no `payment` key to a
  // delivery without one.
  it("parses payment.paid_at wherever an interface types it as a date", () => {
    const outputs: Record<string, string> = {
      watchFormSubmissions: JSON.stringify(
        readJsonc(app.components.webhook.watchFormSubmissions.codeFiles.communication).output
      ),
      getSubmissionSample: JSON.stringify(readJsonc(modules.getSubmissionSample.codeFiles.communication).response.output),
    }

    for (const [name, module] of Object.entries(modules)) {
      const payment = readJsonc(module.codeFiles.interface).find((item: any) => item?.name === "payment")
      if (payment?.spec?.find((item: any) => item.name === "paid_at")?.type !== "date") continue

      expect(outputs[name], name).toMatch(/withParsedPayment\(/)
      expect(outputs[name], name).not.toMatch(/"payment":/)
    }
  })

  it("keeps paid_at in the trigger's samples a valid ISO date", () => {
    const samples = readJsonc(modules.watchFormSubmissions.codeFiles.samples)
    expect(new Date(samples.payment.paid_at).toISOString()).toBe(samples.payment.paid_at)
  })

  it("passes every custom IML function's own tests", () => {
    expect(Object.keys(functions).sort()).toEqual(["parsePayment", "withParsedPayment"])

    for (const [name, fn] of Object.entries(functions)) {
      const code = readFileSync(join(appRoot, fn.codeFiles.code), "utf8")
      expect(code.startsWith(`function ${name}(`), name).toBe(true)
      expect(code.length, name).toBeLessThanOrEqual(5000)

      const { passed, failed } = runFunctionTests(name)
      expect(failed, name).toEqual([])
      expect(passed.length, name).toBeGreaterThan(0)
    }
  })

  // A published app cannot delete a module. One that should not ship is
  // hidden in Make and labelled so (Make: App visibility).
  it("marks the retired sample module so nobody picks it up", () => {
    expect(modules.getSubmissionSample.label).toBe(`${doNotUse}Get a submission sample`)
    for (const [name, module] of Object.entries(modules)) {
      if (name !== "getSubmissionSample") expect(module.label.startsWith(doNotUse), name).toBe(false)
    }
  })
})
