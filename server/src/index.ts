import { Hono } from 'hono'
import { recipe } from './routes/recipe.js'
import { keys } from './routes/keys.js'
import { brewsRoute } from './routes/brews.js'

const app = new Hono()
app.get('/health', (c) => c.json({ ok: true }))
app.route('/api/recipe', recipe)
app.route('/api/keys', keys)
app.route('/api/brews', brewsRoute)

export default app
