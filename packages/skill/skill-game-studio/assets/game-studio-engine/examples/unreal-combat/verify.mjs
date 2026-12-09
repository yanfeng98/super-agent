/** Build the current Unreal project and require fresh commandlet evidence. */
import { spawnSync } from 'node:child_process'
import { closeSync, existsSync, fstatSync, mkdtempSync, openSync, readFileSync, readSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'

const cwd = process.cwd()
const project = join(cwd, 'StudioCombat.uproject')
const host = process.platform === 'win32' ? ['Win64', 'win-x64', '.exe'] : ['Linux', 'linux-x64', '']
const engineRoot = process.env.UNREAL_ENGINE_ROOT
const maxRunMs = 480_000

function logTail(path) {
  const file = openSync(path, 'r')
  try {
    const size = fstatSync(file).size
    const bytes = Buffer.alloc(Math.min(size, 8 * 1024))
    const length = readSync(file, bytes, 0, bytes.length, size - bytes.length)
    return bytes.toString('utf8', 0, length).trim()
  } finally {
    closeSync(file)
  }
}

function verify() {
  if (!existsSync(project) || !existsSync(join(cwd, 'Source/StudioCombatEditor.Target.cs'))) {
    console.error('Run this check from the Unreal game directory containing StudioCombat.uproject.')
    return 1
  }
  if (!engineRoot || !isAbsolute(engineRoot)) {
    console.error('Unreal smoke unverified. Set UNREAL_ENGINE_ROOT to the absolute path of the Unreal 5.8 installation.')
    return 1
  }
  if (process.arch !== 'x64' || !['linux', 'win32'].includes(process.platform)) {
    console.error('The Unreal batch wrapper targets Linux and Windows x64.')
    return 1
  }

  const [platform, dotnetPlatform, exe] = host
  const engine = join(engineRoot, 'Engine')
  const editor = join(engine, 'Binaries', platform, exe ? 'UnrealEditor-Cmd.exe' : 'UnrealEditor')
  const dotnet = process.env.UNREAL_DOTNET
    || join(engine, 'Binaries/ThirdParty/DotNet/10.0', dotnetPlatform, `dotnet${exe}`)
  const buildTool = join(engine, 'Binaries/DotNET/UnrealBuildTool/UnrealBuildTool.dll')
  for (const required of [editor, dotnet, buildTool]) {
    if (!existsSync(required)) {
      console.error(`Unreal smoke unverified. Tool unavailable: ${required}`)
      return 1
    }
  }

  const temp = mkdtempSync(join(tmpdir(), 'studio-unreal-'))
  const log = join(temp, 'process.log')
  const evidence = join(temp, 'result.txt')
  const deadline = Date.now() + maxRunMs

  function run(label, program, args, env = process.env) {
    const logFile = openSync(log, 'w')
    try {
      const result = spawnSync(program, args, {
        cwd, env, timeout: Math.max(1, deadline - Date.now()), windowsHide: true, stdio: ['ignore', logFile, logFile],
      })
      if (result.status === 0) return true
      console.error(`${label} failed (${result.error?.message ?? (result.signal || `exit ${result.status}`)}).`)
    } finally {
      closeSync(logFile)
    }
    const tail = logTail(log)
    if (tail) console.error(tail)
    return false
  }

  try {
    if (!run('UnrealBuildTool', dotnet, [buildTool, 'StudioCombatEditor', platform, 'Development',
      `-Project=${project}`, '-NoHotReloadFromIDE', '-NoEngineChanges'])) return 1

    const env = { ...process.env, DSH_STUDIO_UNREAL_EVIDENCE: evidence }
    if (!run('Unreal commandlet', editor, [project, '-run=StudioCombatSmoke', '-unattended',
      '-nop4', '-nosplash', '-NullRHI', '-NoShaderCompile', '-stdout', '-FullStdOutLogOutput'], env)) return 1

    const marker = existsSync(evidence) ? readFileSync(evidence, 'utf8') : ''
    if (!/^GAME_STUDIO_UNREAL_OK unreal=5\.8\.\d+ joints=2 attacks=2 hits=2$/u.test(marker)) {
      const tail = logTail(log)
      if (tail) console.error(tail)
      console.error('Unreal smoke failed. The commandlet did not produce complete Unreal 5.8 verification evidence.')
      return 1
    }
    console.log(marker)
    return 0
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

process.exitCode = verify()
