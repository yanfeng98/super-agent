#pragma once

#include "CoreMinimal.h"

class UProceduralMeshComponent;

// Shares the CPU-skinned pose and contact timing between the pawn and commandlet.
class FStudioCombatMotion
{
public:
    static constexpr float Windup = 0.24f;
    static constexpr float Contact = 0.44f;
    static constexpr float Duration = 0.88f;
    static constexpr int32 JointCount = 2;

    bool BeginAttack();
    void Advance(float Seconds);
    bool IsAttacking() const { return bAttacking; }
    int32 HitCount() const { return Hits; }
    FVector TipPosition() const;
    static FVector TargetPosition();
    void WriteSkin(UProceduralMeshComponent& Mesh) const;

private:
    float Elapsed = 0.f;
    bool bAttacking = false;
    int32 Hits = 0;
};
