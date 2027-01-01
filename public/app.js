const form = document.getElementById('search')
if (form) {
  const results = document.getElementById('results')
  let timer, request
  const update = async () => {
    const query = new URLSearchParams([...new FormData(form)].filter(([, value]) => value))
    const url = '/?' + query
    request?.abort()
    request = new AbortController()
    try {
      const response = await fetch(url, { headers: { 'x-partial': '1' }, signal: request.signal })
      if (!response.ok) return
      results.innerHTML = await response.text()
      history.replaceState(null, '', url) // every search has a shareable link
    } catch (error) {
      if (error.name !== 'AbortError') throw error
    }
  }
  form.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(update, 350) })
  document.getElementById('near').addEventListener('click', () => navigator.geolocation?.getCurrentPosition(({ coords }) => {
    form.lat.value = coords.latitude.toFixed(5)
    form.lng.value = coords.longitude.toFixed(5)
    update()
  }))
}
