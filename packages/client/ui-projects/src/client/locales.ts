/** `projects` namespace dictionaries for the Projects page and its sidebar entry. */

/** Dictionary namespace owned by this plugin. */
export const NS = 'projects'

/** Simplified Chinese dictionary (the key-set source of truth). */
export const zh = {
  'panel': '项目',
  'page.title': '项目',
  'list.aria': '项目列表',
  'loading': '正在加载项目',
  'empty.title': '暂无项目',
  'empty.body': '此安装尚未内置任何场景项目。',
  'error.title': '无法加载项目',
  'error.body': '读取场景库失败，请重试',
  'error.retry': '重试',
  'card.previewAlt': '{name} 的预览图',
  'card.source': '来自 {upstream} · {commit}',
} as const

/** English dictionary, key-identical to the Chinese source of truth. */
export const en: Record<ProjectsKey, string> = {
  'panel': 'Projects',
  'page.title': 'Projects',
  'list.aria': 'Projects list',
  'loading': 'Loading projects',
  'empty.title': 'No projects yet',
  'empty.body': 'This installation has no scene projects.',
  'error.title': "Couldn't load projects",
  'error.body': 'The scene library could not be read. Try again.',
  'error.retry': 'Retry',
  'card.previewAlt': 'Preview of {name}',
  'card.source': 'From {upstream} · {commit}',
}

/** Key domain of the `projects` namespace (zh is the source of truth). */
export type ProjectsKey = keyof typeof zh

/** Japanese copy, checked against the English keys. */
export const ja = {
  'panel': 'プロジェクト',
  'page.title': 'プロジェクト',
  'list.aria': 'プロジェクト一覧',
  'loading': 'プロジェクトを読み込み中',
  'empty.title': 'プロジェクトがありません',
  'empty.body': 'このインストールにはシーンプロジェクトがありません。',
  'error.title': 'プロジェクトを読み込めませんでした',
  'error.body': 'シーンライブラリを読み取れませんでした。もう一度お試しください。',
  'error.retry': '再試行',
  'card.previewAlt': '{name} のプレビュー',
  'card.source': '{upstream} より · {commit}',
} satisfies Record<keyof typeof en, string>

/** Spanish dictionary, checked against the English keys. */
export const es = {
  'panel': 'Proyectos',
  'page.title': 'Proyectos',
  'list.aria': 'Lista de proyectos',
  'loading': 'Cargando proyectos',
  'empty.title': 'Aún no hay proyectos',
  'empty.body': 'Esta instalación no tiene proyectos de escena.',
  'error.title': 'No se pudieron cargar los proyectos',
  'error.body': 'No se pudo leer la biblioteca de escenas. Inténtalo de nuevo.',
  'error.retry': 'Reintentar',
  'card.previewAlt': 'Vista previa de {name}',
  'card.source': 'De {upstream} · {commit}',
} satisfies Record<keyof typeof en, string>

/** French dictionary, checked against the English keys. */
export const fr = {
  'panel': 'Projets',
  'page.title': 'Projets',
  'list.aria': 'Liste des projets',
  'loading': 'Chargement des projets',
  'empty.title': 'Aucun projet',
  'empty.body': 'Cette installation ne contient aucun projet de scène.',
  'error.title': 'Impossible de charger les projets',
  'error.body': 'La bibliothèque de scènes n’a pas pu être lue. Réessayez.',
  'error.retry': 'Réessayer',
  'card.previewAlt': 'Aperçu de {name}',
  'card.source': 'Depuis {upstream} · {commit}',
} satisfies Record<keyof typeof en, string>

/** German dictionary, checked against the English keys. */
export const de = {
  'panel': 'Projekte',
  'page.title': 'Projekte',
  'list.aria': 'Projektliste',
  'loading': 'Projekte werden geladen',
  'empty.title': 'Noch keine Projekte',
  'empty.body': 'Diese Installation enthält keine Szenenprojekte.',
  'error.title': 'Projekte konnten nicht geladen werden',
  'error.body': 'Die Szenenbibliothek konnte nicht gelesen werden. Versuchen Sie es erneut.',
  'error.retry': 'Erneut versuchen',
  'card.previewAlt': 'Vorschau von {name}',
  'card.source': 'Von {upstream} · {commit}',
} satisfies Record<keyof typeof en, string>

/** Russian dictionary, checked against the English keys. */
export const ru = {
  'panel': 'Проекты',
  'page.title': 'Проекты',
  'list.aria': 'Список проектов',
  'loading': 'Загрузка проектов',
  'empty.title': 'Проектов пока нет',
  'empty.body': 'В этой установке нет проектов сцен.',
  'error.title': 'Не удалось загрузить проекты',
  'error.body': 'Не удалось прочитать библиотеку сцен. Повторите попытку.',
  'error.retry': 'Повторить',
  'card.previewAlt': 'Предпросмотр {name}',
  'card.source': 'Из {upstream} · {commit}',
} satisfies Record<keyof typeof en, string>

/** Portuguese dictionary, checked against the English keys. */
export const pt = {
  'panel': 'Projetos',
  'page.title': 'Projetos',
  'list.aria': 'Lista de projetos',
  'loading': 'Carregando projetos',
  'empty.title': 'Ainda não há projetos',
  'empty.body': 'Esta instalação não tem projetos de cena.',
  'error.title': 'Não foi possível carregar os projetos',
  'error.body': 'Não foi possível ler a biblioteca de cenas. Tente novamente.',
  'error.retry': 'Tentar novamente',
  'card.previewAlt': 'Prévia de {name}',
  'card.source': 'De {upstream} · {commit}',
} satisfies Record<keyof typeof en, string>
