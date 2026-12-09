#include "StudioCombatMotion.h"

#include "ProceduralMeshComponent.h"

namespace
{
constexpr double ElbowDistance = 100.0;
constexpr double TipDistance = 190.0;
constexpr double ContactRadius = 14.0;

struct FPoseKey
{
    float Time;
    float Shoulder;
    float Elbow;
};

const FPoseKey Keys[] =
{
    {0.f, 0.f, 0.f},
    {FStudioCombatMotion::Windup, -62.f, -52.f},
    {FStudioCombatMotion::Contact, 30.f, 9.f},
    {0.57f, 63.f, 31.f},
    {FStudioCombatMotion::Duration, 0.f, 0.f}
};

struct FArmPose
{
    FQuat Shoulder;
    FQuat Elbow;

    FVector Skin(const FVector& Vertex, float ShoulderWeight) const
    {
        const FVector Pivot(ElbowDistance, 0.0, 0.0);
        const FVector ShoulderPoint = Shoulder.RotateVector(Vertex);
        const FVector ElbowPoint = Shoulder.RotateVector(Pivot + Elbow.RotateVector(Vertex - Pivot));
        return FMath::Lerp(ElbowPoint, ShoulderPoint, ShoulderWeight);
    }

    FVector Tip() const { return Skin(FVector(TipDistance, 0.0, 0.0), 0.f); }
};

FArmPose Sample(float Time)
{
    for (int32 Index = 1; Index < UE_ARRAY_COUNT(Keys); ++Index)
    {
        const FPoseKey& Start = Keys[Index - 1];
        const FPoseKey& End = Keys[Index];
        if (Time <= End.Time)
        {
            const float Alpha = FMath::SmoothStep(0.f, 1.f, (Time - Start.Time) / (End.Time - Start.Time));
            // Rotate in the X/Z plane, where positive angles lift the forearm.
            const FVector Axis(0.0, -1.0, 0.0);
            return {
                FQuat(Axis, FMath::DegreesToRadians(FMath::Lerp(Start.Shoulder, End.Shoulder, Alpha))),
                FQuat(Axis, FMath::DegreesToRadians(FMath::Lerp(Start.Elbow, End.Elbow, Alpha)))
            };
        }
    }
    return {FQuat::Identity, FQuat::Identity};
}
}

bool FStudioCombatMotion::BeginAttack()
{
    if (bAttacking) return false;
    Elapsed = 0.f;
    bAttacking = true;
    return true;
}

void FStudioCombatMotion::Advance(float Seconds)
{
    if (!bAttacking || Seconds <= 0.f) return;

    const float Next = FMath::Min(Elapsed + Seconds, Duration);
    if (Elapsed < Contact && Next >= Contact &&
        FVector::DistSquared(Sample(Contact).Tip(), TargetPosition()) <= FMath::Square(ContactRadius))
    {
        ++Hits;
    }
    Elapsed = Next;
    if (Elapsed >= Duration) bAttacking = false;
}

FVector FStudioCombatMotion::TipPosition() const
{
    return Sample(Elapsed).Tip();
}

FVector FStudioCombatMotion::TargetPosition()
{
    // Center of the target for this rig, independent of the sampled attack.
    return FVector(156.6, 0.0, 106.6);
}

void FStudioCombatMotion::WriteSkin(UProceduralMeshComponent& Mesh) const
{
    const FArmPose Pose = Sample(Elapsed);
    constexpr double RingX[] = {0., 72., ElbowDistance, 128., TipDistance};
    constexpr double RingWidth[] = {15., 15., 12., 10., 4.};
    constexpr float Weights[] = {1.f, 1.f, 0.5f, 0.f, 0.f};

    TArray<FVector> Vertices;
    TArray<int32> Triangles;
    for (int32 Ring = 0; Ring < UE_ARRAY_COUNT(RingX); ++Ring)
    {
        const double Width = RingWidth[Ring];
        const FVector2D Corners[] = {{-Width, -Width}, {Width, -Width}, {Width, Width}, {-Width, Width}};
        for (int32 Corner = 0; Corner < UE_ARRAY_COUNT(Corners); ++Corner)
        {
            const FVector Rest(RingX[Ring], Corners[Corner].X, Corners[Corner].Y);
            Vertices.Add(Pose.Skin(Rest, Weights[Ring]));
            if (Ring + 1 == UE_ARRAY_COUNT(RingX)) continue;

            const int32 A = Ring * 4 + Corner;
            const int32 B = Ring * 4 + (Corner + 1) % 4;
            Triangles.Append({A, A + 4, B, B, A + 4, B + 4});
        }
    }
    const int32 Last = Vertices.Num() - 4;
    Triangles.Append({0, 1, 2, 0, 2, 3, Last, Last + 2, Last + 1, Last, Last + 3, Last + 2});

    TArray<FVector> Normals;
    Normals.Init(FVector::ZeroVector, Vertices.Num());
    for (int32 Index = 0; Index < Triangles.Num(); Index += 3)
    {
        const int32 A = Triangles[Index];
        const int32 B = Triangles[Index + 1];
        const int32 C = Triangles[Index + 2];
        const FVector Normal = FVector::CrossProduct(Vertices[C] - Vertices[A], Vertices[B] - Vertices[A]);
        Normals[A] += Normal;
        Normals[B] += Normal;
        Normals[C] += Normal;
    }
    for (FVector& Normal : Normals) Normal.Normalize();
    const TArray<FVector2D> UVs;
    const TArray<FLinearColor> Colors;
    const TArray<FProcMeshTangent> Tangents;
    if (Mesh.GetNumSections() == 0)
    {
        Mesh.CreateMeshSection_LinearColor(0, Vertices, Triangles, Normals, UVs, Colors, Tangents, false, false);
    }
    else
    {
        Mesh.UpdateMeshSection_LinearColor(0, Vertices, Normals, UVs, Colors, Tangents, false);
    }
}
