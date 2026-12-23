# yotsap

Official Node.js client for the [Yotsap](https://yotsap.com) API: send WhatsApp messages and verification codes, and verify webhooks.

- No dependency, TypeScript types included
- Node.js 22.12 or later, `import` or `require`
- [API reference](https://api.yotsap.com/v1/docs)

## Install

```bash
npm install yotsap-node
```

## Send a message

Create a key in your Yotsap client area. A key belongs to one number.

```js
import { Yotsap } from 'yotsap-node'

const yotsap = new Yotsap({ apiKey: process.env.YOTSAP_KEY })

await yotsap.sendText({ phone: '212600000000', text: 'Hello' })
```

**Use it on your server only.** In a browser or a mobile app, anyone could read your key.

`phone` takes digits only, without `+`. For a group, use `chatId` instead:

```js
await yotsap.sendText({ chatId: '120363000000000001@g.us', text: 'Hello everyone' })
```

Send a file of 512 KB at most:

```js
import { readFile } from 'node:fs/promises'

await yotsap.sendFile({
  phone: '212600000000',
  mimetype: 'application/pdf',
  filename: 'invoice.pdf',
  data: await readFile('invoice.pdf'),
  text: 'Your invoice',
})
```

## Verification codes

```js
const { id, resendAfter } = await yotsap.sendOtp({ phoneNumber: '+212600000000', locale: 'en' })

// Later, with the 6 digits typed by the person:
try {
  await yotsap.verifyOtp({ id, code })
} catch (error) {
  if (error.code === 'wrong_code') console.log(`${error.attemptsLeft} attempts left`)
  else throw error
}
```

Here `phoneNumber` starts with `+`.

## Methods

| Group   | Methods                                                                             |
| ------- | ----------------------------------------------------------------------------------- |
| Read    | `status` `messages` `chats` `groups` `exists`                                       |
| Send    | `sendText` `sendPoll` `sendImage` `sendVideo` `sendVoice` `sendFile` `sendLocation` |
| Actions | `reaction` `seen` `typing`                                                          |
| Codes   | `sendOtp` `verifyOtp`                                                               |

## Errors

| Error                  | Meaning                                                                   |
| ---------------------- | ------------------------------------------------------------------------- |
| `YotsapError`          | The call was refused, or a read failed. Test `error.code`.                |
| `YotsapUncertainError` | The connection failed during a send: **the message may already be gone.** |

```js
import { YotsapError, YotsapUncertainError } from 'yotsap-node'

try {
  await yotsap.sendText({ phone: '212600000000', text: 'Hello' })
} catch (error) {
  if (error instanceof YotsapUncertainError) {
    // Do not send again without checking, or the person may get it twice.
  } else if (error instanceof YotsapError) {
    console.error(error.code, error.status, error.requestId)
  } else throw error
}
```

Common codes: `invalid_key`, `not_connected`, `contact_required`, `sending_limit`, `rate_limited`. `error.retryAfter` gives the seconds to wait, when known. The API may add codes: always handle the unknown ones.

**Sends are never repeated automatically.** Reads are, twice at most.

## Webhooks

Pass the **raw** body, before any JSON parsing.

```js
import express from 'express'
import { verifyWebhook, YotsapWebhookError } from 'yotsap-node'

const app = express()

app.post('/webhooks/yotsap', express.raw({ type: 'application/json' }), (req, res) => {
  try {
    const event = verifyWebhook({
      body: req.body,
      signature: req.headers['x-yotsap-signature'],
      secret: process.env.YOTSAP_WEBHOOK_SECRET,
    })
    // An event may arrive twice: skip an event.id you have already handled.
    console.log(event.event, event.id)
    res.sendStatus(200)
  } catch (error) {
    if (!(error instanceof YotsapWebhookError)) throw error
    res.sendStatus(401)
  }
})
```

## Options

| Option      | Default                  |                                                    |
| ----------- | ------------------------ | -------------------------------------------------- |
| `apiKey`    | required                 | Your key                                           |
| `baseUrl`   | `https://api.yotsap.com` | HTTPS only, except on `localhost`                  |
| `timeoutMs` | `35000`                  | Keep it above 30000: the API may answer up to then |
| `fetch`     | global `fetch`           | For your tests                                     |

## Versions

This library follows [Semantic Versioning](https://semver.org). Before 1.0, a breaking change raises the second number. See the [changelog](CHANGELOG.md).

## License

[MIT](LICENSE). Yotsap is an independent service, not affiliated with WhatsApp or Meta.
