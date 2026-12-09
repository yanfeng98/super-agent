using System;
using UnityEngine;

namespace GameStudio.Combat
{
    // A procedural shoulder and elbow with a blend-weighted ring at the joint.
    public sealed class StudioCombatRig : IDisposable
    {
        public const float Windup = 0.24f;
        public const float Contact = 0.44f;
        public const float Duration = 0.88f;
        private const float ContactRadius = 0.14f;

        private readonly Transform shoulder;
        private readonly Transform elbow;
        private readonly Transform tip;
        private readonly AnimationClip clip;
        private readonly Mesh mesh;
        private readonly Vector3 localTarget;
        private float elapsed;

        public GameObject Root { get; }
        public SkinnedMeshRenderer Skin { get; }
        public Vector3 TipPosition => tip.position;
        public Vector3 TargetPosition => Root.transform.TransformPoint(localTarget);
        public bool IsAttacking { get; private set; }
        public int Hits { get; private set; }

        public StudioCombatRig()
        {
            Root = new GameObject("Studio combat rig");
            shoulder = Joint(Root.transform, "Shoulder", Vector3.zero);
            elbow = Joint(shoulder, "Elbow", Vector3.right);
            tip = Joint(elbow, "Tip", Vector3.right * 0.9f);

            Skin = Root.AddComponent<SkinnedMeshRenderer>();
            Skin.rootBone = shoulder;
            Skin.bones = new[] { shoulder, elbow };
            mesh = MakeSkin();
            Skin.sharedMesh = mesh;
            Skin.localBounds = new Bounds(Vector3.zero, Vector3.one * 4.2f);

            clip = new AnimationClip { legacy = true, name = "Studio attack" };
            AddRotation("Shoulder", 0f, -62f, 30f, 63f);
            AddRotation("Shoulder/Elbow", 0f, -52f, 9f, 31f);
            clip.EnsureQuaternionContinuity();
            Sample(Contact);
            localTarget = Root.transform.InverseTransformPoint(TipPosition);
            Sample(0f);
        }

        public bool BeginAttack()
        {
            if (IsAttacking) return false;
            elapsed = 0f;
            IsAttacking = true;
            Sample(0f);
            return true;
        }

        public void Advance(float seconds)
        {
            if (!IsAttacking || seconds <= 0f) return;

            float next = Mathf.Min(elapsed + seconds, Duration);
            if (elapsed < Contact && next >= Contact)
            {
                // Evaluate contact at the authored frame even when a long frame skips over it.
                Sample(Contact);
                if (Vector3.Distance(TipPosition, TargetPosition) <= ContactRadius) Hits++;
            }
            elapsed = next;
            Sample(elapsed);
            if (elapsed >= Duration) IsAttacking = false;
        }

        public void Dispose()
        {
            Release(Root);
            Release(mesh);
            Release(clip);
        }

        internal static void Release(UnityEngine.Object value)
        {
            if (Application.isPlaying) UnityEngine.Object.Destroy(value);
            else UnityEngine.Object.DestroyImmediate(value);
        }

        private void Sample(float time) => clip.SampleAnimation(Root, time);

        private void AddRotation(string path, float rest, float windup, float contact, float followThrough)
        {
            float[] times = { 0f, Windup, Contact, 0.57f, Duration };
            float[] angles = { rest, windup, contact, followThrough, rest };
            for (int axis = 0; axis < 4; axis++)
            {
                var keys = new Keyframe[times.Length];
                for (int frame = 0; frame < times.Length; frame++)
                {
                    Quaternion rotation = Quaternion.AngleAxis(angles[frame], Vector3.forward);
                    keys[frame] = new Keyframe(times[frame], rotation[axis]);
                }

                clip.SetCurve(path, typeof(Transform), "localRotation." + "xyzw"[axis], new AnimationCurve(keys));
            }
        }

        private Mesh MakeSkin()
        {
            float[] heights = { 0f, 0.72f, 1f, 1.28f, 1.9f };
            float[] widths = { 0.15f, 0.15f, 0.12f, 0.1f, 0.04f };
            float[] shoulderWeights = { 1f, 1f, 0.5f, 0f, 0f };
            var vertices = new Vector3[heights.Length * 4];
            var weights = new BoneWeight[vertices.Length];
            var triangles = new int[(heights.Length - 1) * 24 + 12];
            int index = 0;
            for (int ring = 0; ring < heights.Length; ring++)
            {
                float width = widths[ring];
                Vector2[] corners =
                {
                    new Vector2(-width, -width), new Vector2(width, -width),
                    new Vector2(width, width), new Vector2(-width, width)
                };

                for (int corner = 0; corner < 4; corner++)
                {
                    int current = ring * 4 + corner;
                    vertices[current] = new Vector3(heights[ring], corners[corner].x, corners[corner].y);
                    weights[current] = new BoneWeight
                    {
                        boneIndex0 = 0, boneIndex1 = 1,
                        weight0 = shoulderWeights[ring], weight1 = 1f - shoulderWeights[ring]
                    };
                    if (ring == heights.Length - 1) continue;

                    int next = ring * 4 + (corner + 1) % 4;
                    triangles[index++] = current;
                    triangles[index++] = next;
                    triangles[index++] = current + 4;
                    triangles[index++] = next;
                    triangles[index++] = next + 4;
                    triangles[index++] = current + 4;
                }
            }
            int last = vertices.Length - 4;
            int[] caps = { 0, 2, 1, 0, 3, 2, last, last + 1, last + 2, last, last + 2, last + 3 };
            Array.Copy(caps, 0, triangles, index, caps.Length);

            var result = new Mesh { name = "Studio two-bone skin" };
            result.vertices = vertices;
            result.triangles = triangles;
            result.bindposes = new[]
            {
                shoulder.worldToLocalMatrix * Root.transform.localToWorldMatrix,
                elbow.worldToLocalMatrix * Root.transform.localToWorldMatrix
            };
            result.boneWeights = weights;
            result.RecalculateNormals();
            result.RecalculateBounds();
            return result;
        }

        private static Transform Joint(Transform parent, string name, Vector3 offset)
        {
            Transform joint = new GameObject(name).transform;
            joint.SetParent(parent, false);
            joint.localPosition = offset;
            return joint;
        }
    }
}
