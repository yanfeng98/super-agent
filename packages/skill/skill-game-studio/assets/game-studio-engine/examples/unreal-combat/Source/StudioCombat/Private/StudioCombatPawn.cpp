#include "StudioCombatPawn.h"

#include "Camera/CameraComponent.h"
#include "Components/InputComponent.h"
#include "Components/PointLightComponent.h"
#include "Components/SceneComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/Engine.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "GameFramework/WorldSettings.h"
#include "InputCoreTypes.h"
#include "ProceduralMeshComponent.h"
#include "UObject/ConstructorHelpers.h"

AStudioCombatPawn::AStudioCombatPawn()
{
    PrimaryActorTick.bCanEverTick = true;

    SetRootComponent(CreateDefaultSubobject<USceneComponent>(TEXT("Root")));
    Arm = CreateDefaultSubobject<UProceduralMeshComponent>(TEXT("Arm"));
    Arm->SetupAttachment(RootComponent);
    Arm->SetCollisionEnabled(ECollisionEnabled::NoCollision);

    UStaticMeshComponent* Target = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("TrainingTarget"));
    Target->SetupAttachment(RootComponent);
    Target->SetRelativeLocation(FStudioCombatMotion::TargetPosition());
    Target->SetRelativeScale3D(FVector(0.28));
    Target->SetCollisionEnabled(ECollisionEnabled::NoCollision);
    static ConstructorHelpers::FObjectFinder<UStaticMesh> Sphere(TEXT("/Engine/BasicShapes/Sphere.Sphere"));
    if (Sphere.Succeeded()) Target->SetStaticMesh(Sphere.Object);

    UCameraComponent* Camera = CreateDefaultSubobject<UCameraComponent>(TEXT("CombatCamera"));
    Camera->SetupAttachment(RootComponent);
    const FVector CameraPosition(92.0, -395.0, 135.0);
    Camera->SetRelativeLocation(CameraPosition);
    Camera->SetRelativeRotation((FVector(92.0, 0.0, 15.0) - CameraPosition).Rotation());
    Camera->SetFieldOfView(68.f);

    UPointLightComponent* Light = CreateDefaultSubobject<UPointLightComponent>(TEXT("CombatKey"));
    Light->SetupAttachment(RootComponent);
    Light->SetRelativeLocation(FVector(65.0, -160.0, 240.0));
    Light->SetAttenuationRadius(850.f);
    Light->SetIntensity(65000.f);
}

void AStudioCombatPawn::BeginPlay()
{
    Super::BeginPlay();
    Motion.WriteSkin(*Arm);
    ShowHits();
}

void AStudioCombatPawn::SetupPlayerInputComponent(UInputComponent* Input)
{
    Super::SetupPlayerInputComponent(Input);
    Input->BindKey(EKeys::SpaceBar, IE_Pressed, this, &AStudioCombatPawn::Attack);
}

void AStudioCombatPawn::Tick(float DeltaSeconds)
{
    Super::Tick(DeltaSeconds);
    if (!Motion.IsAttacking()) return;

    const int32 PreviousHits = Motion.HitCount();
    Motion.Advance(DeltaSeconds);
    Motion.WriteSkin(*Arm);
    if (Motion.HitCount() != PreviousHits) ShowHits();
}

void AStudioCombatPawn::Attack()
{
    Motion.BeginAttack();
}

void AStudioCombatPawn::ShowHits() const
{
    if (GEngine)
    {
        GEngine->AddOnScreenDebugMessage(0, 30.f, FColor::Cyan,
            FString::Printf(TEXT("Space: attack    Training hits: %d"), Motion.HitCount()));
    }
}

AStudioCombatGameMode::AStudioCombatGameMode()
{
    DefaultPawnClass = AStudioCombatPawn::StaticClass();
}

AActor* AStudioCombatGameMode::ChoosePlayerStart_Implementation(AController* Player)
{
    if (AActor* Start = Super::ChoosePlayerStart_Implementation(Player)) return Start;
    return GetWorld()->GetWorldSettings();
}
