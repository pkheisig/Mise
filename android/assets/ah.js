// Called only in the dedicated AH WebView. Never read credentials or cookies.
((sku, expected, increment) => {
 if (location.origin !== 'https://www.ah.nl' || document.readyState !== 'complete') return null
 if ([...document.querySelectorAll('button,a,[role="button"]')].some(e=>e.getClientRects().length && /^(?:inloggen|log in|sign in)$/i.test((e.innerText||e.getAttribute('aria-label')||'').trim()))) return 'login'
 if (location.pathname.replace(/\/$/,'') === '/mijnlijst' && !sku) {
  const text = document.querySelector('main')?.innerText || ''
  if (!text.startsWith('Winkelmandje') || /\b(inloggen|log in om)\b/i.test(text)) return null
  const lines = [...document.querySelectorAll('[data-testid="myl-lane-product"]')]
  if (!lines.length && !/^\s*(?:je|jouw|uw) winkelmandje is (?:nog )?leeg[.!]?\s*$/im.test(text)) return null
  const cart = {}
  for (const row of lines) {
   const id = row.querySelector('a[href*="/producten/product/wi"]')?.pathname.match(/^\/producten\/product\/(wi\d+)(?:\/|$)/)?.[1]
   const qty = row.querySelector('[data-testid="quantity-stepper-quantity-input"]')?.value
   if (!id || id in cart || !/^[1-9]\d?$/.test(qty)) return null
   cart[id] = +qty
  }
  return cart
 }
 if (!sku || location.pathname.split('/').slice(1,4).join('/') !== 'producten/product/'+sku) return null
 const heroes = document.querySelectorAll('[data-testid="pdp-hero-basket-actions"]')
 if (heroes.length !== 1) return null
 const hero = heroes[0], inputs = hero.querySelectorAll('[data-testid="quantity-stepper-quantity-input"]')
 if (inputs.length !== 1 || !/^(0|[1-9]\d?)$/.test(inputs[0].value)) return null
 const qty = +inputs[0].value
 if (!increment) return qty
 if (qty !== expected) return false
 const test = qty ? 'quantity-stepper-increase-button' : 'pdp-hero-basket-actions-add-to-cart-button'
 const buttons = hero.querySelectorAll('[data-testid="'+test+'"]')
 const button = buttons[0]
 if (buttons.length !== 1 || button.disabled || button.getAttribute('aria-disabled') === 'true' || !button.getClientRects().length) return false
 button.click()
 return true
})
