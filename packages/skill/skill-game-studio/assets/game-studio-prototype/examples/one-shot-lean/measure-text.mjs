/** Measure the starter's DOM text and instrumented canvas labels inside Chromium. */
import assert from 'node:assert/strict'

/** Start collecting text drawn to the playfield before game code runs. */
export function traceCanvasText() {
  const context = CanvasRenderingContext2D.prototype
  const fillRect = context.fillRect
  const fillText = context.fillText
  window.studioCanvasText = []
  context.fillRect = function (x, y, width, height) {
    if (this.canvas.id === 'playfield' && x === 0 && y === 0 && width === this.canvas.width && height === this.canvas.height) {
      window.studioCanvasText.length = 0
    }
    return fillRect.call(this, x, y, width, height)
  }
  context.fillText = function (text, x, y, maxWidth) {
    if (this.canvas.id === 'playfield' && window.studioCanvasText.length < 32) {
      const measure = this.measureText(text)
      const transformed = this.getTransform()
      const visible = this.canvas.getBoundingClientRect()
      const scaleX = this.canvas.clientWidth / this.canvas.width
      const scaleY = this.canvas.clientHeight / this.canvas.height
      const originX = visible.left + this.canvas.clientLeft
      const originY = visible.top + this.canvas.clientTop
      const left = x - measure.actualBoundingBoxLeft
      const right = x + measure.actualBoundingBoxRight
      const top = y - measure.actualBoundingBoxAscent
      const bottom = y + measure.actualBoundingBoxDescent
      const mx = Math.trunc((left + right) / 2)
      const my = Math.trunc((top + bottom) / 2)
      const colorCanvas = document.createElement('canvas')
      colorCanvas.width = colorCanvas.height = 1
      const colors = colorCanvas.getContext('2d')
      colors.fillStyle = this.fillStyle
      colors.globalAlpha = this.globalAlpha
      colors.fillRect(0, 0, 1, 1)
      window.studioCanvasText.push({
        text: String(text),
        readable: transformed.isIdentity && typeof this.fillStyle === 'string' &&
          (maxWidth === undefined || maxWidth >= measure.width),
        rect: [originX + left * scaleX, originY + top * scaleY, originX + right * scaleX, originY + bottom * scaleY],
        height: (bottom - top) * scaleY,
        color: [...colors.getImageData(0, 0, 1, 1).data],
        backgrounds: [[mx, my], [Math.trunc(left + 2), my], [Math.trunc(right - 2), my]]
          .map(([px, py]) => [...this.getImageData(px, py, 1, 1).data]),
      })
    }
    return maxWidth === undefined ? fillText.call(this, text, x, y) : fillText.call(this, text, x, y, maxWidth)
  }
}

/** Return measured text or a precise failure before a named check can pass. */
export async function measureGameText(page, scene) {
  const state = await page.evaluate(() => {
    const pixel = document.createElement('canvas')
    pixel.width = pixel.height = 1
    const ctx = pixel.getContext('2d')
    function color(value) {
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = value
      ctx.fillRect(0, 0, 1, 1)
      return [...ctx.getImageData(0, 0, 1, 1).data]
    }
    const dom = ['h1', 'main > p', '#status'].map(selector => {
      const element = document.querySelector(selector)
      if (!element || !element.textContent.trim()) return { text: selector, readable: false }
      const style = getComputedStyle(element)
      const range = document.createRange()
      range.selectNodeContents(element)
      const background = [255, 255, 255, 255]
      const ancestors = []
      for (let node = element; node; node = node.parentElement) ancestors.unshift(getComputedStyle(node))
      for (const item of ancestors) {
        const source = color(item.backgroundColor)
        const alpha = source[3] / 255
        for (let channel = 0; channel < 3; channel++) {
          background[channel] = source[channel] * alpha + background[channel] * (1 - alpha)
        }
      }
      return {
        text: element.textContent.trim(),
        readable: ancestors.every(item => item.opacity === '1' && item.visibility === 'visible' && item.backgroundImage === 'none'),
        height: Number.parseFloat(style.fontSize),
        color: color(style.color),
        backgrounds: [background],
        rects: [...range.getClientRects()].map(rect => [rect.left, rect.top, rect.right, rect.bottom]),
      }
    })
    const canvas = window.studioCanvasText.map(value => ({ ...value, rects: [value.rect] }))
    return { width: innerWidth, height: innerHeight, canvas: canvas.length, labels: [...dom, ...canvas] }
  })
  const context = scene + ' at ' + state.width + '×' + state.height
  assert.ok(state.canvas > 0, 'Canvas text was not measured in ' + context)
  function luminance(rgb) {
    return rgb.slice(0, 3).map(value => value / 255).map(value =>
      value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
      .reduce((total, value, index) => total + value * [0.2126, 0.7152, 0.0722][index], 0)
  }
  const measured = []
  for (const label of state.labels) {
    const name = context + ' ' + JSON.stringify(label.text)
    assert.ok(label.readable && label.rects?.length && label.backgrounds.every(color => color[3] === 255),
      'Text could not be assessed in ' + name)
    assert.ok(label.height >= 14, 'Text is under 14 CSS pixels in ' + name)
    const alpha = label.color[3] / 255
    const ratio = Math.min(...label.backgrounds.map(background => {
      const ink = luminance(label.color.slice(0, 3).map((channel, index) => channel * alpha + background[index] * (1 - alpha)))
      const ground = luminance(background)
      return (Math.max(ink, ground) + 0.05) / (Math.min(ink, ground) + 0.05)
    }))
    assert.ok(ratio >= 3, 'Text contrast is under 3:1 in ' + name)
    for (const rect of label.rects) {
      assert.ok(rect[0] >= -0.5 && rect[1] >= -0.5 && rect[2] <= state.width + 0.5 && rect[3] <= state.height + 0.5 &&
        rect[2] > rect[0] && rect[3] > rect[1], 'Text extends beyond the viewport in ' + name)
      measured.push({ text: label.text, height: label.height, contrast: ratio, rect })
    }
  }
  for (const [index, left] of measured.entries()) {
    for (const right of measured.slice(index + 1)) {
      if (left.text === right.text) continue
      const [ax1, ay1, ax2, ay2] = left.rect
      const [bx1, by1, bx2, by2] = right.rect
      const area = Math.max(0, Math.min(ax2, bx2) - Math.max(ax1, bx1)) * Math.max(0, Math.min(ay2, by2) - Math.max(ay1, by1))
      const smaller = Math.min((ax2 - ax1) * (ay2 - ay1), (bx2 - bx1) * (by2 - by1))
      assert.ok(area / smaller < 0.25, 'Text overlaps in ' + context + ' ' + JSON.stringify([left.text, right.text]))
    }
  }
  return { scene, width: state.width, height: state.height, measured }
}
