using System;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;

namespace GameStudio.Combat
{
    public static class StudioCombatSmoke
    {
        public static void Run()
        {
            var baked = new Mesh();
            try
            {
                using var rig = new StudioCombatRig();
                Check(rig.Skin.bones.Length == 2 && rig.Skin.sharedMesh.bindposes.Length == 2, "Expected two bound bones");
                Vector3 idle = rig.TipPosition;
                rig.Skin.BakeMesh(baked);
                Vector3[] restVertices = baked.vertices;
                Check(restVertices.Length > 0, "The skinned mesh has no baked geometry");
                int tipVertex = restVertices.Length - 1;

                Check(rig.BeginAttack(), "First attack failed to start");
                rig.Advance(StudioCombatRig.Windup);
                Check(Vector3.Distance(rig.TipPosition, idle) > 0.25f, "The windup did not move the tip");
                rig.Skin.BakeMesh(baked);
                Check(Vector3.Distance(baked.vertices[tipVertex], restVertices[tipVertex]) > 0.25f,
                    "The skin did not follow the joint animation");
                Check(rig.Hits == 0, "Contact fired during windup");
                Check(!rig.BeginAttack(), "Accepted another input during the attack");
                rig.Advance(StudioCombatRig.Contact - StudioCombatRig.Windup + 0.01f);
                Check(rig.Hits == 1, "Expected one hit when the contact frame is crossed");
                rig.Advance(StudioCombatRig.Duration);
                Check(!rig.IsAttacking && rig.Hits == 1, "Recovery repeated contact or left the attack active");
                Check(Vector3.Distance(rig.TipPosition, idle) < 0.001f, "Recovery did not return to the idle pose");
                rig.Skin.BakeMesh(baked);
                Check(Vector3.Distance(baked.vertices[tipVertex], restVertices[tipVertex]) < 0.001f,
                    "Recovery did not restore the resting skin");

                Check(rig.BeginAttack(), "Second attack failed to start");
                rig.Advance(StudioCombatRig.Duration + 0.1f);
                Check(!rig.IsAttacking && rig.Hits == 2, "A single long step must still register exactly one contact");
            }
            finally
            {
                UnityEngine.Object.DestroyImmediate(baked);
            }
            Debug.Log($"GAME_STUDIO_UNITY_OK unity={Application.unityVersion} bones=2 attacks=2 hits=2");
        }

        [MenuItem("Game Studio/Open Combat Preview")]
        public static void OpenPreview()
        {
            if (EditorApplication.isPlayingOrWillChangePlaymode) return;
            if (!EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo()) return;
            EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            new GameObject("Game Studio preview").AddComponent<StudioCombatPreview>();
            EditorApplication.isPlaying = true;
        }

        private static void Check(bool condition, string failure)
        {
            if (!condition) throw new InvalidOperationException(failure);
        }
    }
}
