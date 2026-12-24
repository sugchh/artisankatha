/** A method of a service, whatever it takes. */
export type Method = (...args: never[]) => unknown

/**
 * A service of Medusa's with some of its methods replaced, for a container that one of Medusa's workflows
 * runs in. `instead` answers what stands in for a method, or nothing for one that stays the service's own.
 *
 * Its class stays its own too. Medusa knows a module by that, and only then ties what a workflow's calls
 * emit to the workflow, so that those events wait for its end and go with it when it fails.
 */
export const standIn = <Service extends object>(
  service: Service,
  instead: (key: string | symbol, own: Method) => Method | null | undefined
): Service =>
  new Proxy(service, {
    get(target, key) {
      const own: unknown = Reflect.get(target, key)
      if (typeof own !== "function" || key === "constructor") return own
      return instead(key, own as Method) ?? own.bind(target)
    },
  })
