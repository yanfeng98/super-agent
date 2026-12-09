#include "StudioCombatSmokeCommandlet.h"

#include "HAL/PlatformMisc.h"
#include "Misc/EngineVersion.h"
#include "Misc/FileHelper.h"
#include "ProceduralMeshComponent.h"
#include "StudioCombatMotion.h"
#include "UObject/UObjectGlobals.h"

UStudioCombatSmokeCommandlet::UStudioCombatSmokeCommandlet()
{
    IsClient = false;
    IsEditor = true;
    IsServer = false;
    LogToConsole = true;
}

int32 UStudioCombatSmokeCommandlet::Main(const FString&)
{
    const FString EvidencePath = FPlatformMisc::GetEnvironmentVariable(TEXT("DSH_STUDIO_UNREAL_EVIDENCE"));
    if (EvidencePath.IsEmpty())
    {
        UE_LOG(LogTemp, Error, TEXT("Run verify.mjs to create a fresh evidence path."));
        return 1;
    }

    FStudioCombatMotion Motion;
    UProceduralMeshComponent* Mesh = NewObject<UProceduralMeshComponent>();
    Motion.WriteSkin(*Mesh);
    FProcMeshSection* Skin = Mesh->GetProcMeshSection(0);
    if (!Skin || Skin->ProcVertexBuffer.Num() != 20 || Skin->ProcIndexBuffer.Num() != 108 || !Motion.BeginAttack())
    {
        UE_LOG(LogTemp, Error, TEXT("The rig requires a working procedural skin and a startable attack."));
        return 1;
    }

    const FVector RestVertex = Skin->ProcVertexBuffer.Last().Position;
    const FVector IdleTip = Motion.TipPosition();
    Motion.Advance(FStudioCombatMotion::Windup);
    Motion.WriteSkin(*Mesh);
    Skin = Mesh->GetProcMeshSection(0);
    if (FVector::Dist(RestVertex, Skin->ProcVertexBuffer.Last().Position) < 25.0 ||
        FVector::Dist(IdleTip, Motion.TipPosition()) < 25.0 || Motion.HitCount() != 0 || Motion.BeginAttack())
    {
        UE_LOG(LogTemp, Error, TEXT("Windup should move the joints and skin before contact and reject overlapping input."));
        return 1;
    }

    Motion.Advance(FStudioCombatMotion::Contact - FStudioCombatMotion::Windup + 0.01f);
    if (Motion.HitCount() != 1)
    {
        UE_LOG(LogTemp, Error, TEXT("The first attack did not register exactly one contact."));
        return 1;
    }

    Motion.Advance(FStudioCombatMotion::Duration);
    Motion.WriteSkin(*Mesh);
    Skin = Mesh->GetProcMeshSection(0);
    if (!Motion.TipPosition().Equals(IdleTip, 0.1) ||
        !Skin->ProcVertexBuffer.Last().Position.Equals(RestVertex, 0.1) ||
        Motion.HitCount() != 1 || Motion.IsAttacking() || !Motion.BeginAttack())
    {
        UE_LOG(LogTemp, Error, TEXT("Recovery should restore the resting skin and allow a second attack."));
        return 1;
    }

    Motion.Advance(FStudioCombatMotion::Duration + 0.1f);
    if (Motion.IsAttacking() || Motion.HitCount() != 2)
    {
        UE_LOG(LogTemp, Error, TEXT("The second attack must still register only one hit across a long frame."));
        return 1;
    }

    const FEngineVersion Version = FEngineVersion::Current();
    const FString Marker = FString::Printf(TEXT("GAME_STUDIO_UNREAL_OK unreal=%d.%d.%d joints=%d attacks=2 hits=%d"),
        int32(Version.GetMajor()), int32(Version.GetMinor()), int32(Version.GetPatch()),
        FStudioCombatMotion::JointCount, Motion.HitCount());
    return FFileHelper::SaveStringToFile(Marker, *EvidencePath, FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM) ? 0 : 1;
}
