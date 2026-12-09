using UnityEngine;

namespace GameStudio.Combat
{
    public sealed class StudioCombatPreview : MonoBehaviour
    {
        private StudioCombatRig rig;
        private Material armMaterial;
        private Material targetMaterial;
        private float flashUntil;

        private void Awake()
        {
            rig = new StudioCombatRig();
            rig.Root.transform.SetParent(transform, false);
            armMaterial = new Material(Shader.Find("Standard")) { color = new Color(0.16f, 0.77f, 0.74f) };
            rig.Skin.sharedMaterial = armMaterial;

            var target = GameObject.CreatePrimitive(PrimitiveType.Sphere);
            target.name = "Training target";
            target.transform.SetParent(transform, false);
            target.transform.position = rig.TargetPosition;
            target.transform.localScale = Vector3.one * 0.26f;
            targetMaterial = new Material(Shader.Find("Standard")) { color = Color.gray };
            target.GetComponent<Renderer>().sharedMaterial = targetMaterial;

            var view = new GameObject("Combat camera").AddComponent<Camera>();
            view.transform.SetParent(transform, false);
            view.transform.position = new Vector3(0.85f, 0f, -6f);
            view.orthographic = true;
            view.orthographicSize = 2.5f;
            view.clearFlags = CameraClearFlags.SolidColor;
            view.backgroundColor = new Color(0.08f, 0.10f, 0.13f);

            var keyLight = new GameObject("Key light").AddComponent<Light>();
            keyLight.transform.SetParent(transform, false);
            keyLight.type = LightType.Directional;
            keyLight.transform.rotation = Quaternion.Euler(30f, -20f, 0f);
            keyLight.intensity = 1.4f;
        }

        private void Update()
        {
            int previousHits = rig.Hits;
            rig.Advance(Time.deltaTime);
            if (rig.Hits > previousHits) flashUntil = Time.time + 0.2f;
            targetMaterial.color = Time.time < flashUntil ? Color.yellow : Color.gray;
        }

        private void OnGUI()
        {
            GUI.Label(new Rect(16, 16, 300, 24), $"Training hits: {rig.Hits}");
            if (GUI.Button(new Rect(16, 48, 150, 32), "Attack (Space)")) rig.BeginAttack();

            Event input = Event.current;
            if (input.type == EventType.KeyDown && input.keyCode == KeyCode.Space)
            {
                rig.BeginAttack();
                input.Use();
            }
        }

        private void OnDestroy()
        {
            rig?.Dispose();
            StudioCombatRig.Release(armMaterial);
            StudioCombatRig.Release(targetMaterial);
        }
    }
}
