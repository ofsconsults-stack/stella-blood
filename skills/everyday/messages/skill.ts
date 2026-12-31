import type { Skill } from '../../../contracts/skill.ts'

const text = (value: unknown) => encodeURIComponent(String(value ?? ''))

export const skill: Skill = {
  name: 'messages',
  tools: {
    email: { description: 'Opens the mail app with a finished e-mail. The user sends it.', parameters: {
      to: { type: 'string', description: 'The e-mail address. Leave it out if you don\'t know it.', optional: true },
      subject: { type: 'string', description: 'The subject' }, text: { type: 'string', description: 'The whole e-mail' },
    } },
    message: { description: 'Opens a message app with a finished message. The user sends it.', parameters: {
      app: { type: 'string', description: 'Which app', enum: ['sms', 'whatsapp'] },
      number: { type: 'string', description: 'The phone number with country code. Leave it out if you don\'t know it.', optional: true }, text: { type: 'string', description: 'The whole message' },
    } },
  },
  operations: {
    async email(host, args) {
      const to = String(args.to ?? '').trim()
      if (to && !/^[^\s@,?&]+@[^\s@,?&]+\.[^\s@,?&]+$/.test(to)) return { ok: false, say: `"${to}" is not an e-mail address.` }
      await host.open(`mailto:${text(to)}?subject=${text(args.subject)}&body=${text(String(args.text).replace(/\r?\n/g, '\r\n'))}`)
      return { ok: true, say: `The e-mail is ready in your mail app${to ? '' : ', without an address'}. Check it and press Send.` }
    },
    async message(host, args) {
      const number = String(args.number ?? '').replace(/[^\d+]/g, '')
      await host.open(args.app === 'whatsapp' ? `https://wa.me/${number.replace(/\D/g, '')}?text=${text(args.text)}` : `sms:${number}?body=${text(args.text)}`)
      return { ok: true, say: 'The message is ready. Check it and press Send.' }
    },
  },
}
