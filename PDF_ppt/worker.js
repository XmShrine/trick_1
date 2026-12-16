export default {
  async fetch(request) {
    const { pathname } = new URL(request.url)
    if (!/^\/(?:ppt\.pdf|slides\/p-\d{2}\.png)?$/.test(pathname)) {
      return new Response('Not found', { status: 404 })
    }
    if (!['GET', 'HEAD'].includes(request.method)) {
      return new Response(null, { status: 405 })
    }
    const headers = new Headers()
    if (request.headers.has('Range')) headers.set('Range', request.headers.get('Range'))
    const upstream = await fetch('https://trick-1.pages.dev/PDF_ppt' + pathname, {
      method: request.method, headers
    })
    const response = new Response(upstream.body, upstream)
    response.headers.set('X-Robots-Tag', 'noindex, nofollow')
    return response
  }
}
