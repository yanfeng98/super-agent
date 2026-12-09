using UnrealBuildTool;

public class StudioCombatTarget : TargetRules
{
    public StudioCombatTarget(TargetInfo Target) : base(Target)
    {
        Type = TargetType.Game;
        DefaultBuildSettings = BuildSettingsVersion.Latest;
        IncludeOrderVersion = EngineIncludeOrderVersion.Latest;
        ExtraModuleNames.Add("StudioCombat");
    }
}
