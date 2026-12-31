import type { Skill } from '../../../contracts/skill.ts'
import { getJson } from '../../lib/get.ts'

interface Dns { Status: number; Answer?: { type: number; data: string }[] }
interface Rdap { events?: { eventAction: string; eventDate: string }[]; status?: string[]; entities?: { roles?: string[]; vcardArray?: [string, [string, object, string, string][]] }[] }
const TYPES: Record<string, number> = { A: 1, AAAA: 28, MX: 15, NS: 2, TXT: 16 }

export const skill: Skill = {
  name: 'domain',
  tools: { lookup: { description: 'Gets the owner\'s registrar, dates, addresses, mail servers and mail protection of a domain.', parameters: { domain: { type: 'string', description: 'Such as example.com' } } } },
  operations: {
    async lookup(host, args) {
      const domain = String(args.domain).toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/:?]/)[0]!
      if (!/^([\p{L}\p{N}-]+\.)+[\p{L}\p{N}-]{2,}$/u.test(domain)) return { ok: false, say: `"${args.domain}" is not a domain.` }
      const dns = async (name: string, type: string) => ((await getJson<Dns>(host, `https://dns.google/resolve?type=${type}&name=${encodeURIComponent(name)}`)).Answer ?? []).filter((a) => a.type === TYPES[type]).map((a) => a.data.replace(/\.$/, ''))
      const [a, mx, ns, txt, dmarc] = await Promise.all([dns(domain, 'A'), dns(domain, 'MX'), dns(domain, 'NS'), dns(domain, 'TXT'), dns(`_dmarc.${domain}`, 'TXT')])
      // Each ending has its own registry, to which rdap.org leads.
      const rdap = await host.web.read(`https://rdap.org/domain/${encodeURIComponent(domain)}`).then((page) => JSON.parse(page.text) as Rdap).catch(() => undefined)
      const date = (action: string) => rdap?.events?.find((e) => e.eventAction === action)?.eventDate.slice(0, 10)
      const registrar = rdap?.entities?.find((e) => e.roles?.includes('registrar'))?.vcardArray?.[1].find(([field]) => field === 'fn')?.[3]
      const spf = txt.find((t) => t.includes('v=spf1'))
      if (!rdap && a.length + ns.length + mx.length === 0) return { ok: true, say: `${domain} has no records. It may be free.` }
      return { ok: true, say: [
        rdap ? `${domain}: registered ${date('registration') ?? 'unknown'}, expires ${date('expiration') ?? 'unknown'}, registrar ${registrar ?? 'unknown'}` : `${domain}: the registry gives no information`,
        `Addresses: ${a.join(', ') || 'none'}`, `Name servers: ${ns.join(', ') || 'none'}`, `Mail servers: ${mx.join(', ') || 'none'}`,
        `Protection against forged mail: SPF ${spf ? 'yes' : 'missing'}, DMARC ${dmarc.find((t) => t.includes('v=DMARC1'))?.match(/p=(\w+)/)?.[1] ?? 'missing'}`,
      ].join('\n') }
    },
  },
}
