const clone = (value) => value === undefined ? undefined : structuredClone(value)

function equal(left, right) {
  if (Object.is(left, right)) return true
  if (Array.isArray(left) && Array.isArray(right)) return left.length === right.length && left.every((value, index) => equal(value, right[index]))
  if (!objectLike(left) || !objectLike(right)) return false
  const leftKeys = Object.keys(left).sort()
  const rightKeys = Object.keys(right).sort()
  return leftKeys.length === rightKeys.length && leftKeys.every((key, index) => key === rightKeys[index] && equal(left[key], right[key]))
}

function objectLike(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function keyedArray(values) {
  return Array.isArray(values) && values.every((value) => objectLike(value) && typeof value.id === 'string')
}

function pathPart(value) {
  return String(value).replaceAll('~', '~0').replaceAll('/', '~1')
}

function mergeValue(base, current, local, path, conflicts, changedPaths) {
  if (equal(local, base)) return clone(current)
  if (equal(current, base)) {
    changedPaths.push(path || '/workspace')
    return clone(local)
  }
  if (equal(current, local)) return clone(current)

  if (objectLike(base) && objectLike(current) && objectLike(local)) {
    const result = {}
    const keys = new Set([...Object.keys(base), ...Object.keys(current), ...Object.keys(local)])
    for (const key of keys) {
      const merged = mergeValue(base[key], current[key], local[key], `${path}/${pathPart(key)}`, conflicts, changedPaths)
      if (merged !== undefined) result[key] = merged
    }
    return result
  }

  if (keyedArray(base) && keyedArray(current) && keyedArray(local)) {
    const baseById = new Map(base.map((item) => [item.id, item]))
    const currentById = new Map(current.map((item) => [item.id, item]))
    const localById = new Map(local.map((item) => [item.id, item]))
    const baseOrder = base.map((item) => item.id)
    const currentOrder = current.map((item) => item.id)
    const localOrder = local.map((item) => item.id)
    const remoteReordered = !equal(baseOrder, currentOrder)
    const localReordered = !equal(baseOrder, localOrder)
    let preferredOrder = currentOrder
    if (remoteReordered && localReordered && !equal(currentOrder, localOrder)) {
      conflicts.push({ path: `${path}/@order` || '/workspace/@order', base: baseOrder, current: currentOrder, local: localOrder })
    } else if (localReordered && !remoteReordered) {
      preferredOrder = localOrder
    }
    const ids = new Set([...baseById.keys(), ...currentById.keys(), ...localById.keys()])
    const result = []
    for (const id of ids) {
      const merged = mergeValue(baseById.get(id), currentById.get(id), localById.get(id), `${path}/@${pathPart(id)}`, conflicts, changedPaths)
      if (merged !== undefined) result.push(merged)
    }
    const appended = [...currentOrder, ...localOrder].filter((id, index, values) => values.indexOf(id) === index && !preferredOrder.includes(id))
    const order = [...preferredOrder, ...appended]
    return result.sort((left, right) => order.indexOf(left.id) - order.indexOf(right.id))
  }

  conflicts.push({ path: path || '/workspace', base: clone(base), current: clone(current), local: clone(local) })
  changedPaths.push(path || '/workspace')
  return clone(current)
}

export function threeWayMergeWorkspace(base, current, local) {
  const conflicts = []
  const changedPaths = []
  const workspace = mergeValue(base, current, local, '', conflicts, changedPaths)
  return { workspace, conflicts, changedPaths: [...new Set(changedPaths)] }
}

export function applyWorkspaceChanges(base, changes) {
  return { ...clone(base), ...clone(changes) }
}

export function workspaceChangedPaths(before, after) {
  const paths = []
  function visit(left, right, path) {
    if (equal(left, right)) return
    if (objectLike(left) && objectLike(right)) {
      for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) visit(left[key], right[key], `${path}/${pathPart(key)}`)
      return
    }
    if (keyedArray(left) && keyedArray(right)) {
      const leftById = new Map(left.map((value) => [value.id, value]))
      const rightById = new Map(right.map((value) => [value.id, value]))
      if (!equal(left.map((value) => value.id), right.map((value) => value.id))) paths.push(`${path}/@order`)
      for (const id of new Set([...leftById.keys(), ...rightById.keys()])) visit(leftById.get(id), rightById.get(id), `${path}/@${pathPart(id)}`)
      return
    }
    paths.push(path || '/workspace')
  }
  visit(before, after, '')
  return [...new Set(paths)]
}
