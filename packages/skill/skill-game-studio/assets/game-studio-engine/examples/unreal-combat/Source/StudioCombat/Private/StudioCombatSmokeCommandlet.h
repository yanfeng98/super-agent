#pragma once

#include "Commandlets/Commandlet.h"
#include "StudioCombatSmokeCommandlet.generated.h"

UCLASS()
class UStudioCombatSmokeCommandlet : public UCommandlet
{
    GENERATED_BODY()

public:
    UStudioCombatSmokeCommandlet();
    int32 Main(const FString& Params) override;
};
