// Arranging many files into posts. A group is one post or one set: { files: [keys], title }.
const plain = name => name.replace(/\.[a-z\d]{1,12}$/i, '').replace(/[_-]+/g, ' ').trim() || 'Untitled'
export const singles = files => files.map(file => ({ files: [file.key], title: plain(file.name) }))
export const inSets = (files, size) => Array.from({ length: Math.ceil(files.length / size) }, (_, index) => {
  const own = files.slice(index * size, (index + 1) * size)
  return { files: own.map(file => file.key), title: own.length > 1 ? 'Set ' + (index + 1) : plain(own[0].name) }
})
// A folder inside the ZIP becomes a set. Loose files, and folders called Single or Singles, stay single.
export function byFolder(files) {
  let parts = files.map(file => file.path.split('/').slice(0, -1))
  // Computers often put everything inside one outer folder. That one means nothing.
  while (parts.length && parts[0].length && parts.every(path => path[0] === parts[0][0])) parts = parts.map(path => path.slice(1))
  const groups = [], folders = new Map()
  files.forEach((file, index) => {
    const folder = parts[index].join('/')
    if (!folder || /\bsingles?\b/i.test(folder)) return groups.push({ files: [file.key], title: plain(file.name) })
    if (!folders.has(folder)) { folders.set(folder, { files: [], title: plain(parts[index].at(-1)) }); groups.push(folders.get(folder)) }
    folders.get(folder).files.push(file.key)
  })
  return groups
}
// Takes the chosen files out of their posts and puts them together, in the order they were chosen.
export function makeSet(groups, keys) {
  const at = groups.findIndex(group => group.files.some(key => keys.includes(key)))
  const before = groups.slice(0, at).length
  const rest = groups.map(group => ({ ...group, files: group.files.filter(key => !keys.includes(key)) }))
  const number = groups.filter(group => /^Set \d+$/.test(group.title)).reduce((most, group) => Math.max(most, Number(group.title.slice(4))), 0) + 1
  const set = { files: keys, title: 'Set ' + number }
  return [...rest.slice(0, before), set, ...rest.slice(before)].filter(group => group.files.length)
}
export const splitSet = (groups, index, names) => groups.flatMap((group, position) => position === index ? group.files.map(key => ({ files: [key], title: plain(names[key]) })) : [group])
// Gives each post its own open task of the right type, in order. Tasks without a post stay open, and extra posts get none.
export function mapToTasks(groups, tasks, isVideo) {
  const left = [...tasks]
  return groups.map(group => {
    for (const kind of isVideo(group.files[0]) ? ['reel', 'video'] : ['graphic', 'story']) {
      const at = left.findIndex(task => task.kind === kind)
      if (at >= 0) return left.splice(at, 1)[0]._id
    }
    return ''
  })
}
