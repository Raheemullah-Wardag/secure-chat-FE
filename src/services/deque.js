export class MessageDeque {
  #items = new Map()
  #ids = new Set()
  #front = 0
  #back = 0

  append(message) {
    if (this.#ids.has(message.id)) return false
    this.#ids.add(message.id)
    this.#items.set(this.#back++, message)
    return true
  }

  prependPage(messages) {
    for (const message of [...messages].reverse()) {
      if (this.#ids.has(message.id)) continue
      this.#ids.add(message.id)
      this.#items.set(--this.#front, message)
    }
  }

  values() {
    return Array.from({ length: this.#back - this.#front }, (_, i) => this.#items.get(this.#front + i))
  }
}

