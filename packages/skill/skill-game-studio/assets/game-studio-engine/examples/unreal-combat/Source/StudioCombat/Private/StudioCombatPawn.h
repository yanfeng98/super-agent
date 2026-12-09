#pragma once

#include "CoreMinimal.h"
#include "GameFramework/GameModeBase.h"
#include "GameFramework/Pawn.h"
#include "StudioCombatMotion.h"
#include "StudioCombatPawn.generated.h"

class UProceduralMeshComponent;

UCLASS()
class AStudioCombatPawn : public APawn
{
    GENERATED_BODY()

public:
    AStudioCombatPawn();
    void Tick(float DeltaSeconds) override;

protected:
    void BeginPlay() override;
    void SetupPlayerInputComponent(UInputComponent* Input) override;

private:
    void Attack();
    void ShowHits() const;

    UPROPERTY()
    TObjectPtr<UProceduralMeshComponent> Arm;
    FStudioCombatMotion Motion;
};

UCLASS()
class AStudioCombatGameMode : public AGameModeBase
{
    GENERATED_BODY()

public:
    AStudioCombatGameMode();
    AActor* ChoosePlayerStart_Implementation(AController* Player) override;
};
