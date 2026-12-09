import { buildPatch, fits } from './tuning.mjs'

/** Preview tuning in the current browser and export changes for the Ticket worktree. */
export function openTuning(config, selected) {
  const make = (tag, value) => {
    const element = document.createElement(tag)
    if (value) element.textContent = value
    return element
  }

  const dialog = make('dialog')
  dialog.id = 'tune-panel'
  const heading = make('h2', 'Tune Beacon Field')
  heading.id = 'tune-title'
  dialog.setAttribute('aria-labelledby', heading.id)
  const controls = make('fieldset')
  const fields = []
  for (const [name, entry] of Object.entries(config.values)) {
    const label = make('label', name + ' ')
    const input = make(entry.options ? 'select' : 'input')
    input.dataset.tune = name
    if (entry.options) {
      for (const value of entry.options) input.append(make('option', value))
    } else {
      input.type = 'range'
      input.min = entry.min
      input.max = entry.max
      input.step = entry.step
    }
    input.value = entry.value
    const value = make('output', String(entry.value))
    input.addEventListener('input', () => {
      const next = entry.options ? input.value : input.valueAsNumber
      if (!fits(entry, next)) return
      selected[name] = next
      value.textContent = String(next)
      patch.value = ''
      message.textContent = ''
    })
    label.append(input, ' ', value)
    controls.append(label)
    fields.push({ name, entry, input, value })
  }

  const patch = make('textarea')
  patch.id = 'tune-patch'
  patch.readOnly = true
  patch.rows = 8
  const patchLabel = make('label', 'Tuning patch')
  patchLabel.append(patch)
  const message = make('p')
  message.setAttribute('role', 'status')

  const reset = make('button', 'Reset values')
  reset.id = 'tune-reset'
  reset.onclick = () => {
    for (const { name, entry, input, value } of fields) {
      selected[name] = entry.value
      input.value = entry.value
      value.textContent = String(entry.value)
    }
    patch.value = ''
    message.textContent = 'Baseline values restored.'
  }

  const exportButton = make('button', 'Export patch')
  exportButton.id = 'tune-export'
  exportButton.onclick = () => {
    const proposal = buildPatch(config, selected)
    if (!proposal.changes.length) {
      message.textContent = 'Change a value to export a patch.'
      return
    }
    patch.value = JSON.stringify(proposal, null, 2) + '\n'
    patch.focus()
    patch.select()
    message.textContent = 'Copy the patch into the Ticket or save it as a JSON file.'
  }

  const close = make('button', 'Play with these values')
  close.onclick = () => dialog.close()
  const reopen = make('button', 'Tune')
  reopen.onclick = () => dialog.showModal()
  dialog.append(heading, controls, close, ' ', exportButton, ' ', reset, patchLabel, message)
  document.querySelector('main').append(reopen, dialog)
  dialog.showModal()
}
