# abaci-one's deploy path through ArgoCD: its Application, argocd-image-updater
# and the ghcr.io credential the updater reads. ArgoCD itself (the `argocd`
# namespace and release) and cert-manager are declared in the platform repo.

# ArgoCD Application for abaci-app
resource "kubernetes_manifest" "argocd_app" {
  # spec.source.repoURL was hand-migrated to GitHub via kubectl patch (2026-07-18),
  # so that field is owned by the "kubectl-patch" field manager and SSA refuses the
  # apply even though our value is identical. force_conflicts transfers ownership
  # back to Terraform (one-time adoption; annotations stay image-updater's via
  # computed_fields below).
  field_manager {
    force_conflicts = true
  }

  manifest = {
    apiVersion = "argoproj.io/v1alpha1"
    kind       = "Application"
    metadata = {
      name      = "abaci-app"
      namespace = "argocd"
      # Image-updater config (digest write-back via the ArgoCD API). Ignored by
      # computed_fields below (image-updater owns these at runtime); codified
      # here only to document intent.
      annotations = {
        "argocd-image-updater.argoproj.io/image-list"          = "app=ghcr.io/antialias/abaci-one:main"
        "argocd-image-updater.argoproj.io/app.update-strategy" = "digest"
      }
    }
    spec = {
      project = "default"
      source = {
        # ArgoCD pulls abaci-app manifests from GitHub abaci-one (the canonical
        # repo) — migrated from the in-cluster Gitea copy by 2026-07-18, when app
        # rollouts moved to argocd-image-updater + kustomize (ghcr.io digests, see
        # the image-updater annotations above). The old warning about GitHub being
        # stale predates that reconciliation. Codified from live during the
        # 2026-07-20 drift accounting — reverting this URL would repoint deploys
        # at the retired Gitea copy.
        repoURL        = "https://github.com/antialias/abaci-one"
        targetRevision = "main"
        path           = "infra/k8s/abaci-app"
      }
      destination = {
        server    = "https://kubernetes.default.svc"
        namespace = "abaci"
      }
      # Auto-sync enabled for GitOps workflow
      syncPolicy = {
        automated = {
          prune    = true
          selfHeal = true
        }
      }
    }
  }

  # image-updater writes the resolved digest into spec.source.kustomize.images at
  # runtime; TF must not revert it. (annotations/labels are computed by default —
  # re-listed here because setting computed_fields overrides the default list.)
  computed_fields = ["metadata.annotations", "metadata.labels", "spec.source.kustomize"]

}

# ArgoCD Image Updater - automatically updates images when new versions are pushed
resource "helm_release" "argocd_image_updater" {
  name             = "argocd-image-updater"
  repository       = "https://argoproj.github.io/argo-helm"
  chart            = "argocd-image-updater"
  version          = "0.9.1"
  namespace        = "argocd"
  create_namespace = false

  # Registry configuration for ghcr.io
  set {
    name  = "config.registries[0].name"
    value = "ghcr.io"
  }

  set {
    name  = "config.registries[0].prefix"
    value = "ghcr.io"
  }

  set {
    name  = "config.registries[0].api_url"
    value = "https://ghcr.io"
  }

  set {
    name  = "config.registries[0].credentials"
    value = "pullsecret:argocd/ghcr-registry"
  }

}

# Secret for ghcr.io authentication (image-updater needs this to check for new images)
resource "kubernetes_secret" "ghcr_registry_argocd" {
  metadata {
    name      = "ghcr-registry"
    namespace = "argocd"
  }

  type = "kubernetes.io/dockerconfigjson"

  data = {
    ".dockerconfigjson" = jsonencode({
      auths = {
        "ghcr.io" = {
          auth = base64encode("antialias:${var.ghcr_token}")
        }
      }
    })
  }
}
