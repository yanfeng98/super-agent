/** Localized copy for the integrated capabilities settings page. */

/** Dictionary keys owned by this page. */
export type CapabilitiesLocaleKey =
  | 'section.label'
  | 'section.description'
  | 'status.loading'
  | 'status.failed'
  | 'status.memoryUnavailable'
  | 'status.workflowUnavailable'
  | 'status.teamUnavailable'
  | 'status.writeFailed'
  | 'status.invalidDefinition'
  | 'memory.title'
  | 'memory.description'
  | 'memory.toggle'
  | 'workflow.title'
  | 'workflow.description'
  | 'workflow.toggle'
  | 'team.title'
  | 'team.description'
  | 'team.defaultEnabled'
  | 'team.defaultEnabledHint'
  | 'team.definitions'
  | 'team.definitionsHint'
  | 'team.addDefinition'
  | 'team.editDefinition'
  | 'team.deleteDefinition'
  | 'team.saveDefinition'
  | 'team.cancel'
  | 'team.name'
  | 'team.members'
  | 'team.addMember'
  | 'team.removeMember'
  | 'team.category'
  | 'team.prompt'
  | 'team.provider'
  | 'team.model'
  | 'team.boundaries'
  | 'team.maxMembers'
  | 'team.maxParallel'
  | 'team.wallClockMs'
  | 'team.maxTurnsPerMember'
  | 'team.maxMessageBytes'
  | 'team.maxUnreadBytes'
  | 'team.emptyDefinitions'
  | 'team.memberCount'

/** English dictionary. */
export const en: Record<CapabilitiesLocaleKey, string> = {
  'section.label': 'Integrated capabilities',
  'section.description': 'Enable and configure the capabilities shipped with DSH without editing profile or definition files.',
  'status.loading': 'Loading capabilities…',
  'status.failed': 'Could not read the capability state from the Host.',
  'status.memoryUnavailable': 'Memory plugins are not part of this profile.',
  'status.workflowUnavailable': 'The workflow bundle is not installed in this profile.',
  'status.teamUnavailable': 'Team settings are not writable in this profile.',
  'status.writeFailed': 'The Host refused the change.',
  'status.invalidDefinition': 'Check the definition name, member fields, and boundaries.',
  'memory.title': 'Cross-session memory',
  'memory.description': 'Keeps a private Git repository of notes, surfaces relevant notes in active sessions, and enables the Memory panel.',
  'memory.toggle': 'Enable cross-session memory',
  'workflow.title': 'Parallel workflow',
  'workflow.description': 'Adds the workflow tool to run dependency-ordered nodes in parallel, each writing node in its own worktree.',
  'workflow.toggle': 'Enable parallel workflow',
  'team.title': 'Team mode',
  'team.description': 'Gives a root session a shared task board, named team definitions, and configurable boundaries.',
  'team.defaultEnabled': 'Enable Team mode for new sessions',
  'team.defaultEnabledHint': 'Applies to new sessions without a saved choice; existing sessions keep their own selection.',
  'team.definitions': 'Named team definitions',
  'team.definitionsHint': 'Definitions saved here work alongside $DSH_HOME/teams/<name>/config.json and project .dsh/teams/<name>/config.json; project files take precedence.',
  'team.addDefinition': 'Add definition',
  'team.editDefinition': 'Edit',
  'team.deleteDefinition': 'Delete',
  'team.saveDefinition': 'Save definition',
  'team.cancel': 'Cancel',
  'team.name': 'Name',
  'team.members': 'Members',
  'team.addMember': 'Add member',
  'team.removeMember': 'Remove',
  'team.category': 'Category',
  'team.prompt': 'Prompt',
  'team.provider': 'Provider',
  'team.model': 'Model',
  'team.boundaries': 'Boundaries (optional positive integers)',
  'team.maxMembers': 'Max members',
  'team.maxParallel': 'Max parallel',
  'team.wallClockMs': 'Wall clock (ms)',
  'team.maxTurnsPerMember': 'Max turns per member',
  'team.maxMessageBytes': 'Max message bytes',
  'team.maxUnreadBytes': 'Max unread bytes',
  'team.emptyDefinitions': 'No definitions saved in settings yet.',
  'team.memberCount': '{count} member(s)',
}

/** Chinese dictionary. */
export const zh: Record<CapabilitiesLocaleKey, string> = {
  'section.label': '集成能力',
  'section.description': '直接在 Web 上启用并配置随 DSH 交付的能力，无需修改 profile 或定义文件。',
  'status.loading': '正在加载能力状态…',
  'status.failed': '无法从宿主读取能力状态。',
  'status.memoryUnavailable': '当前 profile 不包含记忆插件。',
  'status.workflowUnavailable': '当前 profile 未安装工作流 bundle。',
  'status.teamUnavailable': '当前 profile 不支持写入团队设置。',
  'status.writeFailed': '宿主拒绝了本次修改。',
  'status.invalidDefinition': '请检查定义名称、成员字段和边界设置。',
  'memory.title': '跨会话记忆',
  'memory.description': '维护私有的 Git 笔记仓库，在活跃会话中召回相关笔记，并启用「记忆」面板。',
  'memory.toggle': '启用跨会话记忆',
  'workflow.title': '并行工作流',
  'workflow.description': '启用 workflow 工具，按依赖并行运行节点，每个写节点使用独立 worktree。',
  'workflow.toggle': '启用并行工作流',
  'team.title': '团队模式',
  'team.description': '为根会话提供共享任务板、命名团队定义与可配置边界。',
  'team.defaultEnabled': '为新会话启用团队模式',
  'team.defaultEnabledHint': '仅影响没有已保存选择的新会话；已有会话保留自身选择。',
  'team.definitions': '命名团队定义',
  'team.definitionsHint': '此处保存的定义与 $DSH_HOME/teams/<名称>/config.json 及项目 .dsh/teams/<名称>/config.json 并存；项目文件优先。',
  'team.addDefinition': '添加定义',
  'team.editDefinition': '编辑',
  'team.deleteDefinition': '删除',
  'team.saveDefinition': '保存定义',
  'team.cancel': '取消',
  'team.name': '名称',
  'team.members': '成员',
  'team.addMember': '添加成员',
  'team.removeMember': '移除',
  'team.category': '类别',
  'team.prompt': '提示词',
  'team.provider': '提供商',
  'team.model': '模型',
  'team.boundaries': '边界（可选正整数）',
  'team.maxMembers': '最大成员数',
  'team.maxParallel': '最大并行数',
  'team.wallClockMs': '墙钟时间（毫秒）',
  'team.maxTurnsPerMember': '每成员最大回合数',
  'team.maxMessageBytes': '最大消息字节数',
  'team.maxUnreadBytes': '最大未读字节数',
  'team.emptyDefinitions': '尚未在设置中保存定义。',
  'team.memberCount': '{count} 名成员',
}

/** Japanese dictionary. */
export const ja: Record<CapabilitiesLocaleKey, string> = {
  ...en,
  'section.label': '統合機能',
  'section.description': 'プロファイルや定義ファイルを編集せずに、DSH 同梱の機能を Web から有効化・設定できます。',
  'status.loading': '機能の状態を読み込み中…',
  'status.failed': 'ホストから機能の状態を読み取れませんでした。',
  'status.memoryUnavailable': 'このプロファイルにはメモリープラグインが含まれていません。',
  'status.workflowUnavailable': 'このプロファイルにはワークフローバンドルがインストールされていません。',
  'status.teamUnavailable': 'このプロファイルではチーム設定を書き込めません。',
  'status.writeFailed': 'ホストが変更を拒否しました。',
  'status.invalidDefinition': '定義名、メンバー項目、境界設定を確認してください。',
  'memory.title': 'セッション間メモリー',
  'memory.description': '非公開の Git ノートリポジトリを管理し、アクティブなセッションに関連ノートを提示して「メモリー」パネルを有効にします。',
  'memory.toggle': 'セッション間メモリーを有効化',
  'workflow.title': '並列ワークフロー',
  'workflow.description': '依存順のノードを並列実行する workflow ツールを追加します。書き込みノードは各自の worktree を使います。',
  'workflow.toggle': '並列ワークフローを有効化',
  'team.title': 'チームモード',
  'team.description': 'ルートセッションに共有タスクボード、名前付きチーム定義、設定可能な境界を提供します。',
  'team.defaultEnabled': '新しいセッションでチームモードを有効化',
  'team.definitions': '名前付きチーム定義',
  'team.addDefinition': '定義を追加',
  'team.editDefinition': '編集',
  'team.deleteDefinition': '削除',
  'team.saveDefinition': '定義を保存',
  'team.cancel': 'キャンセル',
  'team.name': '名前',
  'team.members': 'メンバー',
  'team.addMember': 'メンバーを追加',
  'team.removeMember': '削除',
  'team.category': 'カテゴリ',
  'team.prompt': 'プロンプト',
  'team.provider': 'プロバイダー',
  'team.model': 'モデル',
  'team.boundaries': '境界（任意の正の整数）',
  'team.emptyDefinitions': '設定に保存された定義はまだありません。',
}

/** Spanish dictionary. */
export const es: Record<CapabilitiesLocaleKey, string> = {
  ...en,
  'section.label': 'Capacidades integradas',
  'section.description': 'Habilita y configura las capacidades incluidas en DSH desde la Web sin editar archivos de perfil ni definiciones.',
  'status.loading': 'Cargando capacidades…',
  'status.failed': 'No se pudo leer el estado de las capacidades del host.',
  'status.memoryUnavailable': 'Este perfil no incluye los complementos de memoria.',
  'status.workflowUnavailable': 'Este perfil no tiene instalado el paquete de flujo de trabajo.',
  'status.teamUnavailable': 'Este perfil no permite escribir la configuración de equipos.',
  'status.writeFailed': 'El host rechazó el cambio.',
  'status.invalidDefinition': 'Revisa el nombre de la definición, los campos de los miembros y los límites.',
  'memory.title': 'Memoria entre sesiones',
  'memory.description': 'Mantiene un repositorio Git privado de notas, recuerda notas relevantes en sesiones activas y habilita el panel Memoria.',
  'memory.toggle': 'Habilitar memoria entre sesiones',
  'workflow.title': 'Flujo de trabajo paralelo',
  'workflow.description': 'Agrega la herramienta workflow para ejecutar nodos ordenados por dependencias en paralelo, cada nodo de escritura en su propio worktree.',
  'workflow.toggle': 'Habilitar flujo de trabajo paralelo',
  'team.title': 'Modo equipo',
  'team.description': 'Ofrece a la sesión raíz un tablero de tareas compartido, definiciones de equipo con nombre y límites configurables.',
  'team.defaultEnabled': 'Habilitar modo equipo para sesiones nuevas',
  'team.definitions': 'Definiciones de equipo con nombre',
  'team.addDefinition': 'Agregar definición',
  'team.editDefinition': 'Editar',
  'team.deleteDefinition': 'Eliminar',
  'team.saveDefinition': 'Guardar definición',
  'team.cancel': 'Cancelar',
  'team.name': 'Nombre',
  'team.members': 'Miembros',
  'team.addMember': 'Agregar miembro',
  'team.removeMember': 'Quitar',
  'team.category': 'Categoría',
  'team.prompt': 'Indicación',
  'team.provider': 'Proveedor',
  'team.model': 'Modelo',
  'team.boundaries': 'Límites (enteros positivos opcionales)',
  'team.emptyDefinitions': 'Aún no hay definiciones guardadas en la configuración.',
}

/** French dictionary. */
export const fr: Record<CapabilitiesLocaleKey, string> = {
  ...en,
  'section.label': 'Fonctionnalités intégrées',
  'section.description': 'Activez et configurez depuis le Web les fonctionnalités fournies avec DSH sans modifier les fichiers de profil ni de définition.',
  'status.loading': 'Chargement des fonctionnalités…',
  'status.failed': 'Impossible de lire l’état des fonctionnalités depuis l’hôte.',
  'status.memoryUnavailable': 'Ce profil n’inclut pas les plugins de mémoire.',
  'status.workflowUnavailable': 'Le bundle de flux de travail n’est pas installé dans ce profil.',
  'status.teamUnavailable': 'Ce profil n’autorise pas l’écriture des paramètres d’équipe.',
  'status.writeFailed': 'L’hôte a refusé la modification.',
  'status.invalidDefinition': 'Vérifiez le nom de la définition, les champs des membres et les limites.',
  'memory.title': 'Mémoire inter-sessions',
  'memory.description': 'Conserve un dépôt Git privé de notes, rappelle les notes pertinentes dans les sessions actives et active le panneau Mémoire.',
  'memory.toggle': 'Activer la mémoire inter-sessions',
  'workflow.title': 'Flux de travail parallèle',
  'workflow.description': 'Ajoute l’outil workflow pour exécuter en parallèle des nœuds ordonnés par dépendances, chaque nœud d’écriture dans son propre worktree.',
  'workflow.toggle': 'Activer le flux de travail parallèle',
  'team.title': 'Mode équipe',
  'team.description': 'Offre à la session racine un tableau de tâches partagé, des définitions d’équipe nommées et des limites configurables.',
  'team.defaultEnabled': 'Activer le mode équipe pour les nouvelles sessions',
  'team.definitions': 'Définitions d’équipe nommées',
  'team.addDefinition': 'Ajouter une définition',
  'team.editDefinition': 'Modifier',
  'team.deleteDefinition': 'Supprimer',
  'team.saveDefinition': 'Enregistrer la définition',
  'team.cancel': 'Annuler',
  'team.name': 'Nom',
  'team.members': 'Membres',
  'team.addMember': 'Ajouter un membre',
  'team.removeMember': 'Retirer',
  'team.category': 'Catégorie',
  'team.prompt': 'Invite',
  'team.provider': 'Fournisseur',
  'team.model': 'Modèle',
  'team.boundaries': 'Limites (entiers positifs facultatifs)',
  'team.emptyDefinitions': 'Aucune définition enregistrée dans les paramètres.',
}

/** German dictionary. */
export const de: Record<CapabilitiesLocaleKey, string> = {
  ...en,
  'section.label': 'Integrierte Funktionen',
  'section.description': 'Aktivieren und konfigurieren Sie die mit DSH gelieferten Funktionen im Web, ohne Profil- oder Definitionsdateien zu bearbeiten.',
  'status.loading': 'Funktionen werden geladen…',
  'status.failed': 'Der Funktionsstatus konnte vom Host nicht gelesen werden.',
  'status.memoryUnavailable': 'Dieses Profil enthält keine Gedächtnis-Plugins.',
  'status.workflowUnavailable': 'Das Workflow-Bundle ist in diesem Profil nicht installiert.',
  'status.teamUnavailable': 'Team-Einstellungen sind in diesem Profil nicht schreibbar.',
  'status.writeFailed': 'Der Host hat die Änderung abgelehnt.',
  'status.invalidDefinition': 'Prüfen Sie den Definitionsnamen, die Mitgliederfelder und die Grenzen.',
  'memory.title': 'Sitzungsübergreifendes Gedächtnis',
  'memory.description': 'Verwaltet ein privates Git-Notizrepository, ruft relevante Notizen in aktiven Sitzungen ab und aktiviert das Gedächtnis-Panel.',
  'memory.toggle': 'Sitzungsübergreifendes Gedächtnis aktivieren',
  'workflow.title': 'Paralleler Workflow',
  'workflow.description': 'Fügt das workflow-Werkzeug hinzu, um abhängigkeitsgeordnete Knoten parallel auszuführen; jeder Schreibknoten nutzt seinen eigenen Worktree.',
  'workflow.toggle': 'Parallelen Workflow aktivieren',
  'team.title': 'Team-Modus',
  'team.description': 'Gibt der Wurzelsitzung ein gemeinsames Aufgabenboard, benannte Team-Definitionen und konfigurierbare Grenzen.',
  'team.defaultEnabled': 'Team-Modus für neue Sitzungen aktivieren',
  'team.definitions': 'Benannte Team-Definitionen',
  'team.addDefinition': 'Definition hinzufügen',
  'team.editDefinition': 'Bearbeiten',
  'team.deleteDefinition': 'Löschen',
  'team.saveDefinition': 'Definition speichern',
  'team.cancel': 'Abbrechen',
  'team.name': 'Name',
  'team.members': 'Mitglieder',
  'team.addMember': 'Mitglied hinzufügen',
  'team.removeMember': 'Entfernen',
  'team.category': 'Kategorie',
  'team.prompt': 'Prompt',
  'team.provider': 'Anbieter',
  'team.model': 'Modell',
  'team.boundaries': 'Grenzen (optionale positive Ganzzahlen)',
  'team.emptyDefinitions': 'Noch keine Definitionen in den Einstellungen gespeichert.',
}

/** Russian dictionary. */
export const ru: Record<CapabilitiesLocaleKey, string> = {
  ...en,
  'section.label': 'Интегрированные возможности',
  'section.description': 'Включайте и настраивайте возможности DSH прямо в Web без изменения файлов профиля и определений.',
  'status.loading': 'Загрузка возможностей…',
  'status.failed': 'Не удалось прочитать состояние возможностей от узла.',
  'status.memoryUnavailable': 'В этом профиле нет плагинов памяти.',
  'status.workflowUnavailable': 'Пакет workflow не установлен в этом профиле.',
  'status.teamUnavailable': 'Настройки команд недоступны для записи в этом профиле.',
  'status.writeFailed': 'Узел отклонил изменение.',
  'status.invalidDefinition': 'Проверьте имя определения, поля участников и ограничения.',
  'memory.title': 'Память между сессиями',
  'memory.description': 'Ведёт закрытый Git-репозиторий заметок, подсказывает релевантные заметки в активных сессиях и включает панель «Память».',
  'memory.toggle': 'Включить память между сессиями',
  'workflow.title': 'Параллельный рабочий процесс',
  'workflow.description': 'Добавляет инструмент workflow для параллельного выполнения узлов по зависимостям; каждый узел записи использует свой worktree.',
  'workflow.toggle': 'Включить параллельный рабочий процесс',
  'team.title': 'Режим команды',
  'team.description': 'Предоставляет корневой сессии общую доску задач, именованные определения команд и настраиваемые ограничения.',
  'team.defaultEnabled': 'Включать режим команды для новых сессий',
  'team.definitions': 'Именованные определения команд',
  'team.addDefinition': 'Добавить определение',
  'team.editDefinition': 'Изменить',
  'team.deleteDefinition': 'Удалить',
  'team.saveDefinition': 'Сохранить определение',
  'team.cancel': 'Отмена',
  'team.name': 'Имя',
  'team.members': 'Участники',
  'team.addMember': 'Добавить участника',
  'team.removeMember': 'Убрать',
  'team.category': 'Категория',
  'team.prompt': 'Промпт',
  'team.provider': 'Провайдер',
  'team.model': 'Модель',
  'team.boundaries': 'Ограничения (необязательные положительные целые)',
  'team.emptyDefinitions': 'В настройках пока нет сохранённых определений.',
}

/** Portuguese dictionary. */
export const pt: Record<CapabilitiesLocaleKey, string> = {
  ...en,
  'section.label': 'Recursos integrados',
  'section.description': 'Ative e configure os recursos fornecidos com o DSH pela Web sem editar arquivos de perfil ou definição.',
  'status.loading': 'Carregando recursos…',
  'status.failed': 'Não foi possível ler o estado dos recursos do host.',
  'status.memoryUnavailable': 'Este perfil não inclui os plugins de memória.',
  'status.workflowUnavailable': 'O bundle de fluxo de trabalho não está instalado neste perfil.',
  'status.teamUnavailable': 'Este perfil não permite gravar configurações de equipe.',
  'status.writeFailed': 'O host recusou a alteração.',
  'status.invalidDefinition': 'Verifique o nome da definição, os campos dos membros e os limites.',
  'memory.title': 'Memória entre sessões',
  'memory.description': 'Mantém um repositório Git privado de notas, recupera notas relevantes em sessões ativas e ativa o painel Memória.',
  'memory.toggle': 'Ativar memória entre sessões',
  'workflow.title': 'Fluxo de trabalho paralelo',
  'workflow.description': 'Adiciona a ferramenta workflow para executar nós ordenados por dependência em paralelo, cada nó de escrita em seu próprio worktree.',
  'workflow.toggle': 'Ativar fluxo de trabalho paralelo',
  'team.title': 'Modo equipe',
  'team.description': 'Oferece à sessão raiz um quadro de tarefas compartilhado, definições de equipe nomeadas e limites configuráveis.',
  'team.defaultEnabled': 'Ativar modo equipe para novas sessões',
  'team.definitions': 'Definições de equipe nomeadas',
  'team.addDefinition': 'Adicionar definição',
  'team.editDefinition': 'Editar',
  'team.deleteDefinition': 'Excluir',
  'team.saveDefinition': 'Salvar definição',
  'team.cancel': 'Cancelar',
  'team.name': 'Nome',
  'team.members': 'Membros',
  'team.addMember': 'Adicionar membro',
  'team.removeMember': 'Remover',
  'team.category': 'Categoria',
  'team.prompt': 'Prompt',
  'team.provider': 'Provedor',
  'team.model': 'Modelo',
  'team.boundaries': 'Limites (inteiros positivos opcionais)',
  'team.emptyDefinitions': 'Nenhuma definição salva nas configurações ainda.',
}
