/** `persistent` namespace dictionaries (the composer persistent chip's copy). */

/** Simplified Chinese dictionary (the key-set source of truth). */
export const zh = {
  'chip.label': '持续',
  'chip.active.aria': '持续模式已开启，按下关闭',
  'chip.active.title': '持续模式已开启 — 点击关闭（/persistent off）',
  'chip.pending.aria': '持续模式将在下一步切换',
  'chip.pending.title': '持续模式将在下一步切换',
  'chip.exitFailed': '退出持续模式失败',
} satisfies Record<string, string>

/** The persistent namespace key union. */
export type PersistentKey = keyof typeof zh

/** English dictionary, checked complete against the zh key set. */
export const en = {
  'chip.label': 'Persistent',
  'chip.active.aria': 'Persistent mode on, press to turn off',
  'chip.active.title': 'Persistent mode on — click to turn off (/persistent off)',
  'chip.pending.aria': 'Persistent mode changes from the next step',
  'chip.pending.title': 'Persistent mode changes from the next step',
  'chip.exitFailed': 'Failed to turn off persistent mode',
} satisfies Record<PersistentKey, string>

/** Japanese copy, checked against the English keys. */
export const ja = {
  'chip.label': '永続',
  'chip.active.aria': '永続モードはオンです。押すとオフになります',
  'chip.active.title': '永続モードはオンです — クリックでオフ (/persistent off)',
  'chip.pending.aria': '永続モードは次のステップで切り替わります',
  'chip.pending.title': '永続モードは次のステップで切り替わります',
  'chip.exitFailed': '永続モードを終了できませんでした',
} satisfies Record<keyof typeof en, string>

/** Spanish dictionary, checked against the English keys. */
export const es = {
  'chip.label': 'Persistente',
  'chip.active.aria': 'Modo persistente activado, presione para desactivar',
  'chip.active.title': 'Modo persistente activado: haga clic para desactivar (/persistent off)',
  'chip.pending.aria': 'El modo persistente cambia desde el próximo paso',
  'chip.pending.title': 'El modo persistente cambia desde el próximo paso',
  'chip.exitFailed': 'No se pudo salir del modo persistente',
} satisfies Record<keyof typeof en, string>

/** French dictionary, checked against the English keys. */
export const fr = {
  'chip.label': 'Persistant',
  'chip.active.aria': 'Mode persistant activé, appuyez pour désactiver',
  'chip.active.title': 'Mode persistant activé — cliquez pour désactiver (/persistent off)',
  'chip.pending.aria': 'Le mode persistant change à partir de la prochaine étape',
  'chip.pending.title': 'Le mode persistant change à partir de la prochaine étape',
  'chip.exitFailed': 'Échec de la désactivation du mode persistant',
} satisfies Record<keyof typeof en, string>

/** German dictionary, checked against the English keys. */
export const de = {
  'chip.label': 'Dauerbetrieb',
  'chip.active.aria': 'Dauermodus ein, zum Ausschalten drücken',
  'chip.active.title': 'Dauermodus ein – zum Ausschalten klicken (/persistent off)',
  'chip.pending.aria': 'Der Dauermodus wechselt ab dem nächsten Schritt',
  'chip.pending.title': 'Der Dauermodus wechselt ab dem nächsten Schritt',
  'chip.exitFailed': 'Der Dauermodus konnte nicht beendet werden',
} satisfies Record<keyof typeof en, string>

/** Russian dictionary, checked against the English keys. */
export const ru = {
  'chip.label': 'Постоянный',
  'chip.active.aria': 'Постоянный режим включен. Нажмите, чтобы выключить.',
  'chip.active.title': 'Постоянный режим включен — нажмите, чтобы выключить (/persistent off)',
  'chip.pending.aria': 'Постоянный режим изменится со следующего шага',
  'chip.pending.title': 'Постоянный режим изменится со следующего шага',
  'chip.exitFailed': 'Не удалось выключить постоянный режим.',
} satisfies Record<keyof typeof en, string>

/** Portuguese dictionary, checked against the English keys. */
export const pt = {
  'chip.label': 'Persistente',
  'chip.active.aria': 'Modo persistente ativado, pressione para desligar',
  'chip.active.title': 'Modo persistente ativado – clique para desligar (/persistent off)',
  'chip.pending.aria': 'O modo persistente muda a partir do próximo passo',
  'chip.pending.title': 'O modo persistente muda a partir do próximo passo',
  'chip.exitFailed': 'Falha ao desligar o modo persistente',
} satisfies Record<keyof typeof en, string>
