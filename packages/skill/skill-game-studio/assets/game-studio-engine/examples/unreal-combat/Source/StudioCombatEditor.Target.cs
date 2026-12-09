using UnrealBuildTool;

public class StudioCombatEditorTarget : TargetRules
{
    public StudioCombatEditorTarget(TargetInfo Target) : base(Target)
    {
        Type = TargetType.Editor;
        DefaultBuildSettings = BuildSettingsVersion.Latest;
        IncludeOrderVersion = EngineIncludeOrderVersion.Latest;
        ExtraModuleNames.Add("StudioCombat");
    }
}
