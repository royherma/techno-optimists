import { afterEach, describe, expect, it, vi } from 'vitest'
import { chooseGeocode, draftSource, groundQuote, prioritizeEntries, articleDate, auditDraft, draftSchema, evidenceGate, feedLinks, fetchText, FEED_MAX_BYTES, runScout, type Draft, type Source } from '../src/scout-cloudflare'
const source: Source = { url: 'https://nepalitimes.com/news/classroom', title: 'School heat', date: '2026-09-01', text: 'In Nepalganj the classroom reached 39.8 degrees during afternoon lessons.' }
const card: Draft = { eligible: true, reason: '', headline: 'Nepalganj pupils sit through 39.8 degrees under a metal roof', body: 'The metal roof traps heat and the school has no electricity.', type: 'problem', stage: 'ideas', place: 'Nepalganj', country: 'Nepal', problem_key: 'classroom-heat', impact: 1, impact_reason: 'One classroom is documented.', severity: 'moderate', status: 'unsolved', status_note: 'No fix deployed at the source date.', confirms: 'the classroom reached 39.8 degrees', tags: ['heat'], image_subject: 'A classroom with a metal roof' }
afterEach(() => vi.unstubAllGlobals())
describe('remote Scout evidence and network boundaries', () => {
 it('accepts a grounded measurement and rejects misleading substring numbers', () => {
  expect(evidenceGate(card, source, Date.parse('2026-09-12'))).toEqual([])
  expect(evidenceGate({...card,headline:'Nepalganj pupils sit through 9.8 degrees'}, source, Date.parse('2026-09-12'))).toContain('measurement_not_quoted')
 })
 it('rejects stale, future, impossible dates, invented places and unquoted evidence', () => {
  for (const date of ['2025-01-01','2027-01-01','2026-02-30','bad']) expect(evidenceGate(card,{...source,date},Date.parse('2026-09-12'))).toContain('missing_or_stale_source_date')
  expect(evidenceGate({...card,place:'Kathmandu',confirms:'a room reaches 39.8 degrees'},source,Date.parse('2026-09-12'))).toEqual(expect.arrayContaining(['quote_not_exact','local_place_not_grounded']))
 })
 it('rejects solved claims framed as unresolved problems and missing schema fields', () => {
  expect(evidenceGate({...card,status:'solved_elsewhere'},source,Date.parse('2026-09-12'))).toContain('solved_problem_requires_restaging')
  expect(evidenceGate({...card,body:'How do you cool a classroom? The metal roof traps heat.'},source,Date.parse('2026-09-12'))).toContain('body_question')
  expect(evidenceGate({...card,headline:'This classroom reaches 39.8 degrees'},source,Date.parse('2026-09-12'))).toContain('headline_formula')
  expect(draftSchema.safeParse({...card,impact:6}).success).toBe(false)
  expect(draftSchema.safeParse({...card,severity:undefined}).success).toBe(false)
 })
 it('grounds paraphrases with exact short excerpts without inventing or changing measurements', async () => {
  const paraphrased = {...card, confirms: 'lessons hit 39.8 degrees'}
  const grounded = groundQuote(paraphrased, source)
  expect(source.text).toContain(grounded.confirms)
  expect(grounded.confirms.split(/\s+/).length).toBeLessThanOrEqual(15)
  expect(evidenceGate(grounded,source,Date.parse('2026-09-12'))).toEqual([])
  expect(groundQuote({...paraphrased,headline:'Nepalganj pupils sit through 99 degrees'},source).confirms).toBe(paraphrased.confirms)
  const ai = {run:vi.fn().mockResolvedValue({response: JSON.stringify({approved:false,reasons:['wrong physical subject'],headline_supported:false,body_supported:true,location_supported:true,impact_supported:true,status_supported:true,stage_supported:true})})} as unknown as Ai
  expect(await auditDraft(ai,source,grounded)).toContain('content_audit_failed')
 })
 it('prioritizes practical leads without dropping the other feed entries', () => {
  const entries = [{url:'https://nepalitimes.com/politics',title:'Parliament meets'}, {url:'https://nepalitimes.com/water',title:'This solar pump saves 30 farmers water'}]
  expect(prioritizeEntries(entries).map(e=>e.url)).toEqual([entries[1].url,entries[0].url])
  expect(entries[0].title).toBe('Parliament meets')
 })
 it('reads only configured publisher article links and deduplicates tracking URLs', () => {
  const xml = '<rss>' + ['https://nepalitimes.com/news/a?utm_source=x','https://nepalitimes.com/news/a','https://evil.example/news/b','https://nepalitimes.com/'].map(url=>`<item><link><![CDATA[${url}]]></link></item>`).join('') + '</rss>'
  expect(feedLinks(xml)).toEqual(['https://nepalitimes.com/news/a'])
 })
 it('blocks redirects off the allowlist before a second fetch', async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response(null,{status:302,headers:{location:'http://127.0.0.1/secret'}}))
  vi.stubGlobal('fetch',fetcher)
  await expect(fetchText(source.url)).rejects.toThrow('source_host_not_allowed')
  expect(fetcher).toHaveBeenCalledTimes(1)
 })
 it('bounds response bodies even without Content-Length', async () => {
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response('abcdef')))
  await expect(fetchText(source.url,new Set(['nepalitimes.com']),5)).rejects.toThrow('source_too_large')
 })
 it('lets feeds grow past the article cap but still bounds them', async () => {
  vi.stubGlobal('fetch',vi.fn().mockImplementation(async () => new Response('x'.repeat(650_000))))
  await expect(fetchText(source.url,new Set(['nepalitimes.com']))).rejects.toThrow('source_too_large')
  expect((await fetchText(source.url,new Set(['nepalitimes.com']),FEED_MAX_BYTES)).length).toBe(650_000)
  expect(FEED_MAX_BYTES).toBeLessThan(5_000_000)
 })
 it('requires every independent audit field even when approved is true', async () => {
  const verdict = {approved:true,reasons:[],headline_supported:true,body_supported:true,location_supported:true,impact_supported:false,status_supported:true,stage_supported:true}
  const ai = {run:vi.fn().mockResolvedValue({response:JSON.stringify(verdict)})} as unknown as Ai
  expect(await auditDraft(ai,source,card)).toContain('content_audit_failed')
  verdict.impact_supported=true
  vi.mocked(ai.run).mockResolvedValue({response:JSON.stringify(verdict)})
  expect(await auditDraft(ai,source,card)).toEqual([])
 })
 it('extracts publication metadata from an Article graph, ignoring unrelated schema dates', () => {
  const html='<script type="application/ld+json">'+JSON.stringify({'@graph':[{'@type':'WebSite',datePublished:'2000-01-01'},{'@type':'NewsArticle',datePublished:'2026-09-12T09:00:00+05:30'}]})+'</script>'
  expect(articleDate(html)).toBe('2026-09-12')
 })
 it('keeps same-host slash redirects on HTTPS', async () => {
  const f=vi.fn().mockResolvedValueOnce(new Response(null,{status:301,headers:{location:'http://nepalitimes.com/news/classroom/'}})).mockResolvedValueOnce(new Response('article'))
  vi.stubGlobal('fetch',f)
  expect(await fetchText(source.url)).toBe('article')
  expect(String(f.mock.calls[1][0])).toBe('https://nepalitimes.com/news/classroom/')
 })
 it('resolves a city plus its enclosing district but rejects different towns or a national park', () => {
  const city = {name:'Jaipur',category:'place',type:'city',lat:'26.915',lon:'75.818'}
  const district = {name:'Jaipur',category:'boundary',type:'administrative',lat:'26.978',lon:'75.712',boundingbox:['26.4','27.5','74.9','76.2']}
  expect(chooseGeocode([city,district],'Jaipur')).toEqual({lat:26.915,lng:75.818})
  expect(()=>chooseGeocode([city,{...city,lat:'30'}],'Jaipur')).toThrow('ambiguous_geocode')
  expect(()=>chooseGeocode([city,{...district,type:'national_park'}],'Jaipur')).toThrow('ambiguous_geocode')
  expect(()=>chooseGeocode([city,{...district,boundingbox:['10','20','70','80']}],'Jaipur')).toThrow('ambiguous_geocode')
 })
 it('supports several headline measurements when the short quote backs one and the source backs all', () => {
  const s={...source,text:source.text+' The school has 25 pupils.'}
  expect(evidenceGate({...card,headline:'Nepalganj classroom reaches 39.8 degrees for 25 pupils'},s,Date.parse('2026-09-12'))).toEqual([])
  expect(evidenceGate({...card,headline:'Nepalganj classroom reaches 39.8 degrees for 99 pupils'},s,Date.parse('2026-09-12'))).toContain('measurement_not_quoted')
 })
 it('makes no network or AI calls when disabled or when the slot is already claimed', async () => {
  const ai = {run:vi.fn()}, fetcher = vi.fn()
  vi.stubGlobal('fetch',fetcher)
  const env = {DB:{},AI:ai,CACHE:{},MEDIA:{put:vi.fn().mockResolvedValue(null)},SCOUT_ENABLED:'false'} as unknown as Parameters<typeof runScout>[0]
  expect(await runScout(env,Date.now())).toEqual({status:'disabled'})
  env.SCOUT_ENABLED='true'
  expect(await runScout(env,Date.now())).toEqual({status:'already_ran_this_slot'})
  expect(ai.run).not.toHaveBeenCalled();expect(fetcher).not.toHaveBeenCalled()
  expect(env.MEDIA!.put).toHaveBeenCalledWith(expect.stringMatching(/^scout-slots\/\d+$/),expect.any(String),expect.objectContaining({onlyIf:{etagDoesNotMatch:'*'}}))
 })
 it('counts ambiguous_geocode as a rejection instead of a delivery error', async () => {
  const today = new Date().toISOString().slice(0, 10)
  const articleText = 'In Nepalganj the classroom reached 39.8 degrees during afternoon lessons. '.repeat(4)
  class FakeHTMLRewriter {
   private handlers: { sel: string; h: { text?: (t: { text: string; lastInTextNode: boolean }) => void } }[] = []
   on(sel: string, h: { text?: (t: { text: string; lastInTextNode: boolean }) => void }) { this.handlers.push({ sel, h }); return this }
   transform(res: Response) {
    for (const { sel, h } of this.handlers) {
     if (sel === 'title') h.text?.({ text: 'School heat', lastInTextNode: true })
     if (sel === 'article p, main p') h.text?.({ text: articleText, lastInTextNode: true })
    }
    return res
   }
  }
  vi.stubGlobal('HTMLRewriter', FakeHTMLRewriter)
  const rss = `<rss><item><link>https://nepalitimes.com/news/classroom</link><title>School heat</title></item></rss>`
  const html = `<script type="application/ld+json">${JSON.stringify({ '@type': 'NewsArticle', datePublished: today })}</script><article><p>${articleText}</p></article>`
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
   const u = String(input)
   if (u.includes('/feed')) return new Response(rss)
   if (u.includes('nominatim.openstreetmap.org')) return new Response(JSON.stringify([]))
   return new Response(html)
  }))
  const draft = { ...card, problem: 'Classroom heat in Nepalganj.', why_unsolved: '' }
  const audit = { approved: true, reasons: [], headline_supported: true, body_supported: true, location_supported: true, impact_supported: true, status_supported: true, stage_supported: true }
  const ai = { run: vi.fn().mockResolvedValueOnce({ response: JSON.stringify(draft) }).mockResolvedValueOnce({ response: JSON.stringify(audit) }) } as unknown as Ai
  const kv = new Map<string, string>()
  const cache = {
   get: vi.fn(async (k: string) => kv.get(k) ?? null),
   put: vi.fn(async (k: string, v: string) => { kv.set(k, v) }),
   list: vi.fn(async () => ({ keys: [], list_complete: true })),
  } as unknown as KVNamespace
  const db = {
   prepare: vi.fn((sql: string) => ({
    bind: vi.fn(() => ({ first: vi.fn(async () => sql.includes('FROM people') ? { id: 'atlas-id' } : null) })),
   })),
  } as unknown as D1Database
  const env = { DB: db, AI: ai, CACHE: cache, MEDIA: { put: vi.fn().mockResolvedValue({ key: 'claim' }) } as unknown as R2Bucket, SCOUT_ENABLED: 'true' }
  const report = await runScout(env, Date.now(), 'manual', 'nepali-times')
  expect(report).toMatchObject({ status: 'completed', errors: [], rejected: 1, created: 0 })
  expect('metrics' in report && report.metrics).toMatchObject({ delivery_errors: 0, rejected: 1, approved: 0 })
  const sourceRunEntry = [...kv.entries()].find(([k]) => k.startsWith('scout:source-run:'))
  expect(sourceRunEntry).toBeDefined()
  const savedRun = JSON.parse(sourceRunEntry![1])
  expect(savedRun.reasons).toEqual({ ambiguous_geocode: 1 })
  expect(savedRun.articles).toEqual([{ url: 'https://nepalitimes.com/news/classroom', outcome: 'rejected', reasons: ['ambiguous_geocode'] }])
  const seenEntry = [...kv.entries()].find(([k]) => k.startsWith('scout:seen:'))
  expect(seenEntry?.[1]).toBe('rejected')
 })
 it('trims over-240-char problem and why_unsolved prose instead of throwing a ZodError', async () => {
  const longProblem = 'Floodwaters in Kathmandu damaged riverside schools and washed out pedestrian bridges used by 400 students every morning. Local municipalities lack the drainage channels and flood barriers needed to keep classrooms open during monsoon season in the valley.'
  const longWhy = 'Rebuilding budgets are split across three municipal agencies without a single accountable contractor, leaving embankment repairs stalled between fiscal years even though engineering blueprints were approved months ago after the flood swept through the ward'
  expect(longProblem.length).toBeGreaterThan(240)
  expect(longWhy.length).toBeGreaterThan(240)
  const ai = { run: vi.fn().mockResolvedValue({ response: JSON.stringify({ ...card, problem: longProblem, why_unsolved: longWhy }) }) } as unknown as Ai
  const drafted = await draftSource(ai, source)
  expect(drafted).not.toBeNull()
  expect(drafted!.problem.length).toBeLessThanOrEqual(240)
  expect(drafted!.problem).toBe('Floodwaters in Kathmandu damaged riverside schools and washed out pedestrian bridges used by 400 students every morning.')
  expect(drafted!.why_unsolved.length).toBeLessThanOrEqual(240)
  expect(drafted!.why_unsolved.endsWith('...')).toBe(true)
 })
})
