# Soroban Abacus Flashcards — Project Instructions

## Shared Infrastructure — CRITICAL

`infra/terraform/` declares this app's own infrastructure only. The shared k8s infrastructure it once held is in the platform repo (git.dev.abaci.one/antialias/platform, platform#25): Gitea (`k8s/gitea`), the Woodpecker server (`k8s/woodpecker`), the monitoring stack (`k8s/monitoring`), ArgoCD (`k8s/argocd`), cert-manager and its ClusterIssuers (`k8s/cert-manager`) and the Gitea issue bot (`k8s/claude-issue-bot`). Change them there. This root keeps abaci-app's ArgoCD Application, argocd-image-updater and its `ghcr-registry` Secret, and names the `argocd` namespace and the `letsencrypt-*` ClusterIssuers as literals.

### Applying terraform changes

```bash
cd infra/terraform
terraform plan    # uses terraform.tfvars automatically
terraform apply
```

- State is **local** (`terraform.tfstate`), no remote backend
- Vars in `terraform.tfvars` (contains secrets — don't cat unnecessarily)
- Run from this machine, not from the NAS

### k3s access

```bash
ssh antialias@192.168.86.37
sudo KUBECONFIG=/etc/rancher/k3s/k3s.yaml kubectl ...
```

### NAS access

```bash
ssh nas.home.network    # use this hostname, not the IP
```

NAS projects live at `~/projects/`. The NAS runs Docker containers (abaci.one, etc.) but Gitea is on k3s, not Docker.
