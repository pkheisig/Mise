import {surplusWeight} from './planning.js'
import {recipeBook} from './value.js'
import {vegetables,ingredientFamily} from './model.js'
// Recipes have no meat or heat flags. Recognise the catalog's generic IDs
// (including alternative packs) and explicit labels on custom foods.
const unsuitable = /\b(ham|bacon|lamb|turkey|salmon|tuna|shrimp|prawn|zalm|tonijn|bang|spicy|pittig|chill?i|sriracha|sambal|jalapeño|habanero|cayenne|hot sauce)\b/i
const affordableMains = new Set(['chicken','beef','pork','mixedmince','pollock'])
const savory = /\b(bread|toast|cottage|spinach|cheese|tomato|avocado|omelette|savou?ry)\b/i
const staples = ['rice','udon','mie','pasta','potato','sweetpotato','tortilla','couscous']
const flavors = ['pesto','curry','shawarma','teriyaki','soy','cumin','balsamic','lemon','oregano']
const starterBudget = new Set(['cottage-toast','balsamic-caprese','tomato-mozzarella','pesto-pasta','mushroom-pasta','banana-oats',
  'value-new-cottage-cucumber-lemon-toast','value-banana-oats','value-pesto-pasta','value-tomato-mozzarella',
  'value-new-chicken-broccoli-mozzarella-pasta','value-new-ginger-chicken-edamame-rice',
  'value-new-creamy-chicken-broccoli-pasta','value-new-chicken-broccoli-peanut-rice'])

const EXACT_LIMIT = 250000
const SLOT_CAP_MAIN = 18
const SLOT_CAP_SIDE = 11
const MAX_SIDES = 36
const MAX_MAINS = 48

function calcPacks(needed, have, size) {
  const q = Math.round(needed * 1e6) / 1e6
  const rem = q - have
  if (rem <= 0) return 0
  return Math.ceil(rem / size - 1e-10) || 0
}

function ratingBonus(rating) {
  if (rating <= 0) return 0
  if (rating <= 1) return -24
  if (rating <= 2) return -24 + (rating - 1) * 18
  if (rating <= 3) return -6 + (rating - 2) * 8
  return 2 + (rating - 3) * 6
}

function variety(a, b) {
  return (a.staple >= 0 && a.staple === b.staple ? -2 : 0) +
         (a.flavor >= 0 && a.flavor === b.flavor ? -3 : 0)
}

function mergeItems(a, b) {
  const ai = a.idx, aq = a.qty, bi = b.idx, bq = b.qty
  const al = ai.length, bl = bi.length
  const idx = [], qty = []
  let i = 0, j = 0
  while (i < al && j < bl) {
    if (ai[i] === bi[j]) {
      idx.push(ai[i])
      qty.push(aq[i] + bq[j])
      i++; j++
    } else if (ai[i] < bi[j]) {
      idx.push(ai[i]); qty.push(aq[i]); i++
    } else {
      idx.push(bi[j]); qty.push(bq[j]); j++
    }
  }
  while (i < al) { idx.push(ai[i]); qty.push(aq[i]); i++ }
  while (j < bl) { idx.push(bi[j]); qty.push(bq[j]); j++ }
  return {idx: Int32Array.from(idx), qty: Float64Array.from(qty)}
}

function packCheckout(idx, qty, count, pHave, pSize, pPrice) {
  let total = 0
  for (let k = 0; k < idx.length; k++) {
    const i = idx[k]
    total += calcPacks(qty[k] * count, pHave[i], pSize[i]) * pPrice[i]
  }
  return total
}

function candidates(recipes, products, stock, maxMinutes, preferred, excluded, favorites, ratings, minRating, prevSet, seed) {
  const slots = {Breakfast: [], Lunch: [], Dinner: [], Snack: []}
  const prodIndex = new Map()
  const weights = [], pSizeList = [], pPriceList = [], pHaveList = []

  // Give each recipe stable draws, independent of dictionary insertion order.
  function draw() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 2 ** 32
  }

  for (const id of Object.keys(recipes).sort()) {
    const r = recipes[id]
    if (!Object.hasOwn(slots, r.slot) || !(r.minutes <= maxMinutes) || !r.items.length || unsuitable.test(r.title)) continue
    const rawRating = Number(ratings?.[id])
    const rating = Number.isFinite(rawRating) && rawRating > 0 ? Math.min(5, rawRating) : 0
    if (minRating > 0 && rating < minRating) continue

    const foods = new Set()
    const pooled = new Map()
    let plants = 0, fiber = 0, kcal = 0, protein = 0, cost = 0, valid = true, otherMeatCost = 0
    for (const [key, q] of r.items) {
      const p = products[key], food = p?.generic || key
      if (!p || excluded.has(food) || excluded.has(ingredientFamily(food)) || excluded.has(key) || unsuitable.test(food + ' ' + p.name) ||
          !Number.isFinite(p.n?.kcal) || !Number.isFinite(p.n?.protein)) {
        valid = false
        break
      }
      let pi = prodIndex.get(key)
      if (pi === undefined) {
        pi = pSizeList.length
        prodIndex.set(key, pi)
        weights.push(surplusWeight(food)*p.price/p.size)
        pSizeList.push(p.size)
        pPriceList.push(p.price)
        pHaveList.push(stock[key] || 0)
      }
      pooled.set(pi, (pooled.get(pi) || 0) + q)
      foods.add(food)
      foods.add(ingredientFamily(food))
      if (food === 'mixedmince') {
        if (excluded.has('pork') || excluded.has('beef')) { valid = false; break }
        foods.add('beef')
        foods.add('pork')
      }
      if (food !== 'chicken' && affordableMains.has(food)) otherMeatCost += p.price * q / p.size
      if (vegetables.has(food)) plants += q
      fiber += (p.n.fiber || 0) * q / 100
      kcal += p.n.kcal * q / 100
      protein += p.n.protein * q / 100
      cost += p.price * q / p.size
    }
    if (!valid) continue
    if ((r.slot === 'Lunch' || r.slot === 'Dinner') && (otherMeatCost > 2.000001 || ![...foods].some(f=>affordableMains.has(f)))) continue

    const entries = [...pooled].sort((a, b) => a[0] - b[0])
    const idx = new Int32Array(entries.length)
    const qty = new Float64Array(entries.length)
    for (let k = 0; k < entries.length; k++) {
      idx[k] = entries[k][0]
      qty[k] = entries[k][1]
    }

    const rand = draw()
    const explore = draw()
    let score = (favorites.has(id) ? 12 : 0) + ratingBonus(rating) + rand * 4
    // A small tie-breaker within comparable price and nutrition matches.
    score += Math.min(1, plants / 250) + Math.min(1, fiber / 10)
    for (const food of foods) if (preferred.has(food)) score += 6
    if (r.slot === 'Breakfast' && (savory.test([...foods, r.title].join(' ')) ||
        (foods.has('egg') && !foods.has('banana') && !foods.has('honey')))) score += 8

    const count = (r.slot === 'Breakfast' || r.slot === 'Snack') ? 7 : 4
    let packCost = 0
    for (let k = 0; k < idx.length; k++) {
      const pi = idx[k]
      packCost += calcPacks(qty[k] * count, pHaveList[pi], pSizeList[pi]) * pPriceList[pi]
    }

    slots[r.slot].push({
      id, idx, qty, kcal, protein, cost, packCost, score, rating, explore,
      inPrev: prevSet.has(id),
      isStarter: starterBudget.has(id),
      staple: staples.findIndex(x => foods.has(x)),
      flavor: flavors.findIndex(x => foods.has(x)),
    })
  }

  return {
    slots,
    pSize: Float64Array.from(pSizeList),
    pPrice: Float64Array.from(pPriceList),
    pHave: Float64Array.from(pHaveList),
    weights: Float64Array.from(weights),
  }
}

function selectSlotCandidates(list, cap, isMain, lockSet, favorites, hasPrev) {
  if (list.length <= cap) return list
  const chosen = []
  const seen = new Set()
  const add = r => {
    if (!seen.has(r)) {
      seen.add(r)
      chosen.push(r)
    }
  }
  const addTop = (arr, limit, cmp) => {
    if (limit <= 0 || chosen.length >= cap) return
    const sorted = [...arr].sort((a, b) => cmp(a, b) || (a.id < b.id ? -1 : 1))
    let added = 0
    for (const r of sorted) {
      if (seen.has(r)) continue
      add(r)
      if (++added >= limit || chosen.length >= cap) break
    }
  }

  // Always retain locked recipes and starter budget recipes.
  for (const r of list) if (lockSet.has(r.id)) add(r)
  for (const r of list) if (r.isStarter) add(r)

  const decent = list.filter(r => r.rating !== 1)
  const pool = decent.length ? decent : list

  // Favorites and high-rated recipes (excluding 1-star recipes).
  const boosted = list.filter(r => (favorites.has(r.id) && r.rating !== 1) || r.rating >= 4)
  addTop(boosted, isMain ? 4 : 2, (a, b) => (b.score - b.cost / 2) - (a.score - a.cost / 2))

  // Nutrition span (covers custom kcal/protein targets and complements lighter favorites).
  addTop(pool, 1, (a, b) => b.kcal - a.kcal || b.score - a.score)
  addTop(pool, 1, (a, b) => a.kcal - b.kcal || b.score - a.score)
  addTop(pool, 1, (a, b) => b.protein - a.protein || b.score - a.score)

  // Cheapest by pantry-adjusted whole-pack checkout and portion cost.
  addTop(pool, isMain ? 2 : 1, (a, b) => a.packCost - b.packCost || a.cost - b.cost)
  addTop(list, 1, (a, b) => a.packCost - b.packCost || a.cost - b.cost)
  addTop(pool, 1, (a, b) => a.cost - b.cost || a.packCost - b.packCost)
  addTop(list, 1, (a, b) => a.cost - b.cost || a.packCost - b.packCost)

  // Reroll safety: ensure non-previous recipes survive pruning.
  if (hasPrev) {
    const fresh = pool.filter(r => !r.inPrev)
    addTop(fresh.length ? fresh : list.filter(r => !r.inPrev), 2, (a, b) => (b.score - b.cost / 3) - (a.score - a.cost / 3))
  }

  // Top taste + value.
  addTop(pool, isMain ? 4 : 2, (a, b) => (b.score - b.cost / 3 - b.packCost / 40) - (a.score - a.cost / 3 - a.packCost / 40))

  // Seeded exploration across the library for variety between searches.
  addTop(pool, cap - chosen.length, (a, b) => (b.score + b.explore * 10 - b.cost / 3) - (a.score + a.explore * 10 - a.cost / 3))
  if (chosen.length < cap) {
    addTop(list, cap - chosen.length, (a, b) => (b.score - b.cost / 3) - (a.score - a.cost / 3))
  }

  return chosen
}

function buildPairs(left, right, count, pHave, pSize, pPrice) {
  const out = []
  for (let i = 0; i < left.length; i++) {
    const a = left[i]
    for (let j = 0; j < right.length; j++) {
      const b = right[j]
      const {idx, qty} = mergeItems(a, b)
      const pairPackCost = packCheckout(idx, qty, count, pHave, pSize, pPrice)
      out.push({
        a, b, idx, qty, pairPackCost,
        kcal: a.kcal + b.kcal,
        protein: a.protein + b.protein,
        cost: a.cost + b.cost,
        score: a.score + b.score + variety(a, b),
        explore: a.explore + b.explore,
        allPrev: a.inPrev && b.inPrev,
        isStarter: a.isStarter && b.isStarter,
        id: a.id + '\0' + b.id,
      })
    }
  }
  return out
}

function selectSides(sides, cap, minMainKcal, maxMainKcal, maxMainProtein, targetKcal, minProtein) {
  for (const s of sides) {
    const lo = s.kcal + minMainKcal, hi = s.kcal + maxMainKcal
    const kcalGap = targetKcal - 200 > hi ? (targetKcal - 200) - hi : targetKcal + 200 < lo ? lo - (targetKcal + 200) : 0
    const protGap = Math.max(0, minProtein - s.protein - maxMainProtein)
    s.minMiss = kcalGap + protGap * 20
    s.baseScore = s.score - s.cost * 7 / 10
    s.est = s.baseScore - s.pairPackCost / 5
  }

  let selected = sides
  if (sides.length > cap) {
    const chosen = []
    const seen = new Set()
    const add = s => { if (!seen.has(s)) { seen.add(s); chosen.push(s) } }
    const addTop = (limit, cmp) => {
      if (limit <= 0 || chosen.length >= cap) return
      const sorted = [...sides].sort((a, b) => cmp(a, b) || (a.id < b.id ? -1 : 1))
      let added = 0
      for (const s of sorted) {
        if (seen.has(s)) continue
        add(s)
        if (++added >= limit || chosen.length >= cap) break
      }
    }
    for (const s of sides) if (s.isStarter) add(s)
    addTop(14, (a, b) => a.minMiss - b.minMiss || b.est - a.est)
    addTop(10, (a, b) => a.minMiss - b.minMiss || a.pairPackCost - b.pairPackCost || a.cost - b.cost)
    addTop(6, (a, b) => a.pairPackCost - b.pairPackCost || a.cost - b.cost)
    addTop(cap - chosen.length, (a, b) => a.minMiss - b.minMiss || (b.est + b.explore * 4) - (a.est + a.explore * 4))
    selected = chosen
  }

  // Order for fast branch-and-bound convergence: starter/cheapest feasible first, then best estimated score.
  selected.sort((a, b) =>
    a.minMiss - b.minMiss ||
    Number(b.isStarter) - Number(a.isStarter) ||
    b.est - a.est ||
    (a.id < b.id ? -1 : 1)
  )
  // Put the cheapest-pack side at index 0 to establish a tight budget incumbent immediately.
  if (selected.length > 1) {
    let bestIdx = 0
    for (let i = 1; i < selected.length; i++) {
      const c = selected[i], cur = selected[bestIdx]
      if (c.minMiss < cur.minMiss || (c.minMiss === cur.minMiss && c.pairPackCost < cur.pairPackCost)) bestIdx = i
    }
    if (bestIdx > 0) {
      const [first] = selected.splice(bestIdx, 1)
      selected.unshift(first)
    }
  }
  return selected
}

function selectMainsForSide(days, cap, reqL, reqD, hasPrev) {
  if (days.length <= cap) return days
  const chosen = []
  const seen = new Set()
  const add = m => { if (!seen.has(m)) { seen.add(m); chosen.push(m) } }
  const addTop = (arr, limit, cmp) => {
    if (limit <= 0 || chosen.length >= cap) return
    const sorted = [...arr].sort((a, b) => cmp(a, b) || (a.id < b.id ? -1 : 1))
    let added = 0
    for (const m of sorted) {
      if (seen.has(m)) continue
      add(m)
      if (++added >= limit || chosen.length >= cap) break
    }
  }

  for (const m of days) if (m.isStarter) add(m)
  if (reqL && reqD) {
    for (const m of days) if (m.a === reqL && m.b === reqD) add(m)
  }
  if (reqL) {
    const withL = days.filter(m => m.a === reqL)
    addTop(withL, 10, (a, b) => a.miss - b.miss || b.val4 - a.val4)
    addTop(withL, 6, (a, b) => a.miss - b.miss || a.pairPackCost - b.pairPackCost || a.cost - b.cost)
  }
  if (reqD) {
    const withD = days.filter(m => m.b === reqD)
    addTop(withD, 10, (a, b) => a.miss - b.miss || b.val4 - a.val4)
    addTop(withD, 6, (a, b) => a.miss - b.miss || a.pairPackCost - b.pairPackCost || a.cost - b.cost)
  }

  addTop(days, 18, (a, b) => a.miss - b.miss || b.val4 - a.val4)
  addTop(days, 12, (a, b) => a.miss - b.miss || a.pairPackCost - b.pairPackCost || a.cost - b.cost)
  addTop(days, 8, (a, b) => a.miss - b.miss || a.cost - b.cost || a.pairPackCost - b.pairPackCost)
  addTop(days, 6, (a, b) => a.pairPackCost - b.pairPackCost || a.cost - b.cost)
  if (hasPrev) {
    addTop(days.filter(m => !m.allPrev), 6, (a, b) => a.miss - b.miss || b.val4 - a.val4)
  }
  addTop(days, cap - chosen.length, (a, b) => a.miss - b.miss || b.val3 - a.val3)
  return chosen
}

// Keep breakfast and snack fixed for the week. Rotate the two mains after
// day four, repeating a slot only when filters leave a single eligible recipe.
// Rank by budget overrun, daily target violations, then taste and value.
export function generate(options) {
  const match=chooseBook(options)
  if (!match) return null
  const {days,checkout,cost}=match
  return {days,checkout,cost}
}

function chooseBook(options) {
  const {recipes,locks=[],useValue=true}=options
  const original=recipeBook(recipes)
  if (Object.keys(original).length===Object.keys(recipes).length) return search(options)
  // Search both complete books so pack-sharing combinations survive pruning.
  // Keep the exact edition of each locked meal, even when rerolling.
  function run(book){
    for(const id of locks){
      const r=recipes[id]
      if(!r)return null
      const other=r.original||'value-'+id
      if(!locks.includes(other))delete book[other]
      book[id]=r
    }
    return search({...options,recipes:book})
  }
  const classic=run(original)
  const value=useValue?run(recipeBook(recipes,true)):null
  if(!value)return classic
  if(!classic)return value
  const rank=value.over-classic.over||value.miss-classic.miss||classic.score-value.score
  return rank<0?value:classic
}

function search({
  recipes,
  products,
  stock = {},
  budget = 100,
  usePacks = true,
  preferred = [],
  excluded = [],
  favorites = [],
  ratings = {},
  kcal = 3000,
  protein = 150,
  minRating = 0,
  seed = 1,
  maxMinutes = 60,
  locks = [],
  lockedPortions = {},
  previous = [],
}) {
  const targetKcal = Number.isFinite(kcal) ? kcal : 3000
  const minProtein = Number.isFinite(protein) ? protein : 150
  const minRatingFilter = Number.isFinite(minRating) && minRating > 0 ? minRating : 0
  const favSet = new Set(favorites)
  const lockSet = new Set(locks)
  if (Object.keys(lockedPortions).length) {
    recipes = {...recipes}
    for (const [id,qty] of Object.entries(lockedPortions)) {
      if (!lockSet.has(id) || !Object.hasOwn(recipes,id) || !Number.isFinite(qty) || qty <= 0 || qty > 100) return null
      const r = recipes[id]
      recipes[id] = {...r, items:r.items.map(([k,q])=>[k,q*qty])}
    }
  }
  const prevSet = new Set(previous)
  const hasPrev = prevSet.size > 0

  const {slots, pSize, pPrice, pHave, weights} = candidates(
    recipes, products, stock, maxMinutes,
    new Set(preferred), new Set(excluded), favSet, ratings || {}, minRatingFilter, prevSet, seed
  )
  if (Object.values(slots).some(list => !list.length)) return null

  const repeatL = slots.Lunch.length > 1
  const repeatD = slots.Dinner.length > 1

  // Validate locks against eligible recipes and narrow slots immediately where fixed.
  const byId = new Map()
  for (const list of Object.values(slots)) for (const r of list) byId.set(r.id, r)
  const lockedBySlot = {Breakfast: [], Lunch: [], Dinner: [], Snack: []}
  for (const id of lockSet) {
    const r = byId.get(id)
    if (!r) return null
    lockedBySlot[recipes[id].slot].push(r)
  }
  if (lockedBySlot.Breakfast.length > 1 || lockedBySlot.Snack.length > 1 ||
      lockedBySlot.Lunch.length > 2 || lockedBySlot.Dinner.length > 2) return null

  if (lockedBySlot.Breakfast.length === 1) slots.Breakfast = lockedBySlot.Breakfast
  if (lockedBySlot.Snack.length === 1) slots.Snack = lockedBySlot.Snack
  if (lockedBySlot.Lunch.length === 2) slots.Lunch = lockedBySlot.Lunch
  if (lockedBySlot.Dinner.length === 2) slots.Dinner = lockedBySlot.Dinner
  const reqL = lockedBySlot.Lunch.length === 1 ? lockedBySlot.Lunch[0] : null
  const reqD = lockedBySlot.Dinner.length === 1 ? lockedBySlot.Dinner[0] : null

  const rawCombos = slots.Breakfast.length * slots.Snack.length * (slots.Lunch.length * slots.Dinner.length) ** 2
  const prune = rawCombos > EXACT_LIMIT

  const Breakfast = prune ? selectSlotCandidates(slots.Breakfast, SLOT_CAP_SIDE, false, lockSet, favSet, hasPrev) : slots.Breakfast
  const Snack = prune ? selectSlotCandidates(slots.Snack, SLOT_CAP_SIDE, false, lockSet, favSet, hasPrev) : slots.Snack
  const Lunch = prune ? selectSlotCandidates(slots.Lunch, SLOT_CAP_MAIN, true, lockSet, favSet, hasPrev) : slots.Lunch
  const Dinner = prune ? selectSlotCandidates(slots.Dinner, SLOT_CAP_MAIN, true, lockSet, favSet, hasPrev) : slots.Dinner

  const mains = buildPairs(Lunch, Dinner, 4, pHave, pSize, pPrice)
  let minMainKcal = Infinity, maxMainKcal = -Infinity, maxMainProtein = -Infinity
  for (const m of mains) {
    if (m.kcal < minMainKcal) minMainKcal = m.kcal
    if (m.kcal > maxMainKcal) maxMainKcal = m.kcal
    if (m.protein > maxMainProtein) maxMainProtein = m.protein
  }

  const allSides = buildPairs(Breakfast, Snack, 7, pHave, pSize, pPrice)
  const sides = selectSides(allSides, prune ? MAX_SIDES : allSides.length, minMainKcal, maxMainKcal, maxMainProtein, targetKcal, minProtein)

  const pNeeded = new Float64Array(pSize.length)
  const pPacks = new Int32Array(pSize.length)

  function addItems(idx, qty, count) {
    let delta = 0
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k]
      const before = pPacks[i]
      const next = pNeeded[i] + qty[k] * count
      pNeeded[i] = next
      const after = calcPacks(next, pHave[i], pSize[i])
      pPacks[i] = after
      if (after !== before) delta += (after - before) * pPrice[i]
    }
    return delta
  }

  function removeItems(idx, qty, count) {
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k]
      const next = pNeeded[i] - qty[k] * count
      pNeeded[i] = next
      pPacks[i] = calcPacks(next, pHave[i], pSize[i])
    }
  }

  // Only charge the unused fraction of newly opened packs. Keep this
  // penalty nonnegative so the optimistic pruning bounds remain valid.
  function surplus(i,need,packs) {
    return packs ? Math.max(0,pHave[i]+packs*pSize[i]-need)*weights[i] : 0
  }
  let unused = 0
  function deltaItems(idx, qty, count, limit, initial) {
    unused = initial
    let delta = 0
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k]
      const next = pNeeded[i] + qty[k] * count
      const after = calcPacks(next, pHave[i], pSize[i])
      if (usePacks) unused += surplus(i,next,after) - surplus(i,pNeeded[i],pPacks[i])
      const diff = after - pPacks[i]
      if (diff > 0) {
        delta += diff * pPrice[i]
        if (delta > limit) return -1
      }
    }
    return delta
  }

  let best = null
  for (const side of sides) {
    const base = side.pairPackCost
    if (best && base - budget > best.over + 0.006) continue
    if (best && best.over === 0 && side.minMiss * 7 > best.miss) continue

    const sideKcal = side.kcal, sideProt = side.protein, sideBaseScore = side.baseScore
    const dayList = new Array(mains.length)
    let minMiss = Infinity
    for (let i = 0; i < mains.length; i++) {
      const m = mains[i]
      const distance = Math.abs(m.kcal + sideKcal - targetKcal)
      const shortfall = Math.max(0, minProtein - m.protein - sideProt)
      const miss = Math.max(0, distance - 200) + shortfall * 20
      if (miss < minMiss) minMiss = miss
      dayList[i] = {
        a: m.a, b: m.b, idx: m.idx, qty: m.qty,
        cost: m.cost, pairPackCost: m.pairPackCost,
        allPrev: m.allPrev, isStarter: m.isStarter, id: m.id,
        miss, distance,
        val4: m.score - distance * 4 / 140 - m.cost * 4 / 10,
        val3: m.score - distance * 3 / 140 - m.cost * 3 / 10,
      }
    }

    if (best && best.over === 0 && minMiss * 7 > best.miss) continue

    const days = prune ? selectMainsForSide(dayList, MAX_MAINS, reqL, reqD, hasPrev) : dayList
    const firstDays = [...days].sort((a, b) => a.miss - b.miss || b.val4 - a.val4 || (a.id < b.id ? -1 : 1))
    const lastDays = [...days].sort((a, b) => a.miss - b.miss || b.val3 - a.val3 || (a.id < b.id ? -1 : 1))
    const sideMinDayMiss = firstDays[0].miss
    if (best && best.over === 0 && sideMinDayMiss * 7 > best.miss) continue

    let maxVal3Zero = -Infinity
    for (const m of lastDays) {
      if (m.miss > 0) break
      if (m.val3 > maxVal3Zero) maxVal3Zero = m.val3
    }

    if (best && best.over === 0 && best.miss === 0 && sideMinDayMiss === 0) {
      if (sideBaseScore + firstDays[0].val4 + maxVal3Zero - base / 5 + 0.002 <= best.score) continue
    }

    pNeeded.fill(0)
    pPacks.fill(0)
    const sideBase = addItems(side.idx, side.qty, 7)

    for (let fi = 0; fi < firstDays.length; fi++) {
      const first = firstDays[fi]
      if (best && best.over === 0) {
        if (first.miss * 4 + sideMinDayMiss * 3 > best.miss) break
        if (best.miss === 0 && first.miss === 0 &&
            sideBaseScore + first.val4 + maxVal3Zero - sideBase / 5 + 0.002 <= best.score) break
      }

      const partial = sideBase + addItems(first.idx, first.qty, 4)
      let maxCheckout = best ? budget + best.over + 0.006 : Infinity
      if (partial > maxCheckout) {
        removeItems(first.idx, first.qty, 4)
        continue
      }
      if (best && best.over === 0 && best.miss === 0 && first.miss === 0 &&
          sideBaseScore + first.val4 + maxVal3Zero - partial / 5 + 0.002 <= best.score) {
        removeItems(first.idx, first.qty, 4)
        continue
      }

      let initial = 0
      if (usePacks) {
        for (let i=0;i<pSize.length;i++) initial += surplus(i,pNeeded[i],pPacks[i])
      }
      const needL = reqL && first.a !== reqL ? reqL : null
      const needD = reqD && first.b !== reqD ? reqD : null
      const sideAndFirstPrev = hasPrev && side.allPrev && first.allPrev
      const baseFirstScore = sideBaseScore + first.val4

      for (let li = 0; li < lastDays.length; li++) {
        const last = lastDays[li]
        const miss = first.miss * 4 + last.miss * 3
        if (best && best.over === 0 && miss > best.miss) break
        if (best && best.over === 0 && miss === best.miss &&
            baseFirstScore + last.val3 - partial / 5 + 0.002 <= best.score) break

        if ((repeatL && first.a === last.a) || (repeatD && first.b === last.b)) continue
        if (needL && last.a !== needL) continue
        if (needD && last.b !== needD) continue
        if (sideAndFirstPrev && last.allPrev) continue

        const varPenalty = variety(first.a, last.a) + variety(first.b, last.b)
        if (best && best.over === 0 && miss === best.miss &&
            baseFirstScore + last.val3 + varPenalty - partial / 5 + 0.002 <= best.score) continue

        const delta = deltaItems(last.idx, last.qty, 3, maxCheckout - partial, initial)
        if (delta < 0) continue

        const checkout = Math.round((partial + delta) * 100) / 100
        const over = Math.max(0, checkout - budget)
        if (best && over > best.over) continue

        const score = baseFirstScore + last.val3 + varPenalty - checkout / 5 - Math.max(0,unused)
        if (!best || over < best.over || miss < best.miss || (miss === best.miss && score > best.score)) {
          const cost = side.cost * 7 + first.cost * 4 + last.cost * 3
          best = {side, first, last, checkout, cost, over, miss, score}
          maxCheckout = budget + best.over + 0.006
          if (partial > maxCheckout) break
        }
      }

      removeItems(first.idx, first.qty, 4)
    }
  }

  if (!best) return null
  const {side, first, last, checkout, cost} = best
  const days = Array.from({length: 7}, (_, i) => {
    const main = i < 4 ? first : last
    return [side.a, main.a, main.b, side.b].map(({id}) => ({id, qty: Object.hasOwn(lockedPortions,id) ? lockedPortions[id] : 1}))
  })
  return {days, checkout, cost, over:best.over,miss:best.miss,score:best.score}
}
