# K3s Infrastructure for Abaci.one

This directory contains Terraform configuration for deploying the Abaci.one application to a k3s (lightweight Kubernetes) cluster.

## Architecture Overview

```
                    Internet
                        │
                        ▼
            ┌───────────────────┐
            │  NAS Traefik      │  (Entry point, handles SSL for all domains)
            │  (Docker)         │  Config: /volume1/homes/antialias/projects/traefik/services.yaml
            │  - SSL/TLS via    │
            │    Let's Encrypt  │
            │  - Routes to k3s  │
            └─────────┬─────────┘
                      │
                      ▼ passHostHeader: true
            ┌───────────────────┐
            │  k3s Traefik      │  (Internal ingress controller)
            │  - Rate Limiting  │
            │  - HSTS           │
            │  - Path routing   │
            └─────────┬─────────┘
                      │
                      ▼
            ┌───────────────────┐
            │  abaci-app Service│  (Load Balancer)
            └─────────┬─────────┘
                      │
        ┌─────────────┼─────────────┐
        ▼             ▼             ▼
   ┌─────────┐  ┌─────────┐  ┌─────────┐
   │ Pod-0   │  │ Pod-1   │  │ Pod-2   │
   │ PRIMARY │  │ REPLICA │  │ REPLICA │
   │         │  │         │  │         │
   │ LiteFS  │──│ LiteFS  │──│ LiteFS  │
   │ (FUSE)  │  │ (FUSE)  │  │ (FUSE)  │
   │         │  │         │  │         │
   │ Next.js │  │ Next.js │  │ Next.js │
   └────┬────┘  └────┬────┘  └────┬────┘
        │            │            │
        └────────────┴────────────┘
                     │
              ┌──────┴──────┐
              │    Redis    │
              └─────────────┘
```

## Key Components

### StatefulSet: `abaci-app`
- 3 replicas with stable network identities (pod-0, pod-1, pod-2)
- Pod-0 is always the primary (handles database writes)
- Other pods are replicas (receive replicated data via LiteFS)

### LiteFS
- Provides distributed SQLite with automatic replication
- Mounted via FUSE at `/litefs`
- Primary (pod-0) handles all writes
- Replicas maintain read-only copies for load distribution
- **Important:** LiteFS proxy's `fly-replay` header only works on Fly.io, not k8s

### Argo CD (Auto-Deployment)
- Argo CD with argocd-image-updater watches `ghcr.io` for new images
- Automatically triggers rolling updates when new images are detected
- **No manual deployment steps required after pushing to main**

### Services
- **abaci-app**: ClusterIP service, load balances GET requests across all pods
- **abaci-app-primary**: Routes to pod-0 only (for POST/PUT/DELETE/PATCH)
- **abaci-app-headless**: Headless service for pod-to-pod DNS (LiteFS replication)

### Ingress & Write Routing
- Traefik ingress controller (included with k3s)
- SSL certificates via cert-manager + Let's Encrypt
- HSTS, rate limiting, and in-flight request limits
- **IngressRoute** routes write methods (POST/PUT/DELETE/PATCH) to primary service
- This is required because LiteFS proxy on replicas returns `fly-replay` header which k8s doesn't understand

## File Structure

```
infra/terraform/
├── main.tf           # Providers and namespace
├── app.tf            # Main app StatefulSet, Services, Ingress
├── argocd.tf         # abaci-app's Argo CD Application and image updater
├── redis.tf          # Redis deployment for sessions/cache
├── storage.tf        # PVC for vision training data
├── variables.tf      # Input variables
├── outputs.tf        # Terraform outputs
├── versions.tf       # Provider versions
├── .claude/
│   └── LITEFS_K8S.md # LiteFS troubleshooting guide
├── CLAUDE.md         # Agent instructions
└── README.md         # This file
```

## Deployment Workflow

### Automatic (Normal Flow)

1. **Push code to main** → GitHub Actions builds Docker image
2. **Image pushed to ghcr.io** with `:latest` tag
3. **Argo CD image updater detects new image**
4. **Rolling update triggered** automatically

### Manual Infrastructure Changes

When you modify Terraform files:

```bash
cd infra/terraform
terraform plan        # Review changes
terraform apply       # Apply changes
```

### State

Terraform state is not a local file. It is the Secret `tfstate-default-abaci-one`
in the cluster's `abaci-one-tfstate` namespace (the kubernetes backend, in
`versions.tf`), locked by a Lease beside it, so every machine sees one state and
two runs cannot overlap. The backend reads its kubeconfig from `KUBE_CONFIG_PATH`;
the providers read `var.kubeconfig_path`, which defaults to the same file:

```bash
export KUBE_CONFIG_PATH=~/.kube/k3s-config
terraform init
```

### Manual Pod Restart

To force an immediate rollout without waiting for Argo CD:

```bash
kubectl --kubeconfig=~/.kube/k3s-config -n abaci rollout restart statefulset abaci-app
```

## Common Operations

### Check Pod Status
```bash
kubectl --kubeconfig=~/.kube/k3s-config -n abaci get pods
```

### View Logs
```bash
# App logs
kubectl --kubeconfig=~/.kube/k3s-config -n abaci logs abaci-app-0 -f

# Argo CD image updater logs (auto-deployment)
kubectl --kubeconfig=~/.kube/k3s-config -n argocd logs -l app.kubernetes.io/name=argocd-image-updater
```

### Check LiteFS Replication
```bash
# Primary should show "stream connected"
kubectl --kubeconfig=~/.kube/k3s-config -n abaci logs abaci-app-0 | grep stream

# Replicas should show "connected to cluster"
kubectl --kubeconfig=~/.kube/k3s-config -n abaci logs abaci-app-1 | grep connected
```

### Query Production Database
```bash
kubectl --kubeconfig=~/.kube/k3s-config -n abaci exec abaci-app-0 -- sqlite3 /litefs/sqlite.db "SELECT COUNT(*) FROM users"
```

### Scale Replicas
```bash
# Scale to 5 replicas
kubectl --kubeconfig=~/.kube/k3s-config -n abaci scale statefulset abaci-app --replicas=5

# Or update var.app_replicas in terraform.tfvars and apply
```

## Node-Level Configuration

These settings live on the k3s node filesystem (not managed by Terraform) and must be reapplied if the node is reprovisioned.

### Journal Size Limit

Caps systemd journal logs at 500M to prevent disk pressure from log accumulation.

```
# /etc/systemd/journald.conf.d/size-limit.conf
[Journal]
SystemMaxUse=500M
```

### Kubelet Image GC Thresholds

Raised from the defaults (70/50) to avoid premature disk pressure taints on a 92G disk.

```yaml
# /etc/rancher/k3s/config.yaml
kubelet-arg:
  - "image-gc-high-threshold=85"
  - "image-gc-low-threshold=70"
```

If disk usage exceeds 85%, kubelet will start evicting pods and tainting the node with `node.kubernetes.io/disk-pressure:NoSchedule`. To recover: free space (journal vacuum, `crictl rmi --prune`, apt clean) then restart k3s (`sudo systemctl restart k3s`).

## Troubleshooting

### Pods Stuck in Pending
```bash
kubectl --kubeconfig=~/.kube/k3s-config -n abaci describe pod abaci-app-0
```

### LiteFS Cluster ID Mismatch
If replicas fail with "cannot stream from primary with a different cluster id":

```bash
# Scale to 1, delete replica PVC, scale back up
kubectl --kubeconfig=~/.kube/k3s-config -n abaci scale statefulset abaci-app --replicas=1
kubectl --kubeconfig=~/.kube/k3s-config -n abaci delete pvc litefs-data-abaci-app-1
kubectl --kubeconfig=~/.kube/k3s-config -n abaci scale statefulset abaci-app --replicas=3
```

### Argo CD Not Updating
1. Check argocd-image-updater logs for errors
2. Verify Argo CD Application is synced: `kubectl get applications -n argocd`
3. Check if image digest actually changed in ghcr.io

## Environment Variables

| Variable | Description |
|----------|-------------|
| `NODE_ENV` | production |
| `PORT` | 3000 (internal, proxied through LiteFS at 8080) |
| `DATABASE_URL` | /litefs/sqlite.db |
| `REDIS_URL` | redis://redis:6379 |
| `AUTH_SECRET` | NextAuth.js secret (from terraform secret) |

## SSL/TLS

SSL is handled at **two levels**:

1. **NAS Traefik** (external entry point)
   - Terminates SSL for all domains (abaci.one, status.abaci.one, etc.)
   - Issues certs via Let's Encrypt (`certresolver: "myresolver"`)
   - Config: `nas:/volume1/homes/antialias/projects/traefik/services.yaml`

2. **k3s Traefik** (internal)
   - Receives traffic from NAS Traefik (passHostHeader)
   - Handles internal routing and rate limiting
   - Can optionally manage additional certs for internal services

## Adding New Subdomains

To add a new subdomain (e.g., `api.abaci.one`):

1. **Add DNS record** (via Porkbun)
   ```bash
   # CNAME pointing to main domain
   curl -X POST "https://api.porkbun.com/api/json/v3/dns/create/abaci.one" \
     -d '{"name": "api", "type": "CNAME", "content": "abaci.one", ...}'
   ```

2. **Update NAS Traefik** (`services.yaml`)
   ```yaml
   http:
     routers:
       api-k3s:
         rule: "Host(`api.abaci.one`)"
         service: abaci-k3s
         entryPoints: ["websecure"]
         tls:
           certresolver: "myresolver"
       api-k3s-http:
         rule: "Host(`api.abaci.one`)"
         service: abaci-k3s
         entryPoints: ["web"]
         middlewares: ["redirect-https"]
   ```
   File location: `nas:/volume1/homes/antialias/projects/traefik/services.yaml`
   Traefik auto-reloads this file.

3. **Add k3s Ingress** (in Terraform)
   ```hcl
   resource "kubernetes_ingress_v1" "api" {
     # ... standard ingress config
     spec {
       rule {
         host = "api.abaci.one"
         # ...
       }
     }
   }
   ```

4. **Apply Terraform**
   ```bash
   terraform apply
   ```

## Moved out: app-specific monitoring (2026-09-04)

These monitors and their `files/` payloads now live with their applications, following
[platform#25](https://git.dev.abaci.one/antialias/platform/issues/25):

| Monitor | Repository | Terraform root |
|---|---|---|
| OpenClaw | `antialias/openclaw-image` | `infra/terraform/` |
| cc-metrics | `antialias/home-infra-agent-resources` | `services/cc-metrics/infra/terraform/` |
| switch-proxy | `antialias/home-infra-agent-resources` | `services/claude-switch-proxy/infra/terraform/` |
| yoto-bridge | `antialias/yoto-bridge` | `infra/terraform/` |

Each app applies on pushes to `main`, using its own monitoring ServiceAccount and
Kubernetes state backend. The idempotent kubectl commands run on every apply to
restore declared fields and recreate missing objects; file hashes alone cannot
repair live drift. No destroy provisioners or pruning are used.

The eight original null resources were absent from this root's local state
(serial 657, checked before removal). No state move, import, removal, or destroy
was required. For the three latest adoptions, two applies per app ran all six
provisioners and left all 12 existing objects identical, including resourceVersions.
All three Prometheus targets remained up. App source commits: home-infra `4b7a2e1`,
yoto-bridge `5aa93ee`; OpenClaw's corrected apply path is `0c466fd`.

**Do not apply this root to perform these migrations.** Its unrelated ArgoCD
configuration discrepancy can prune two live PVCs. Existing scrape bearer Secrets
are unchanged; reproducible CI management is still platform#25 item 4.

**The shared monitoring stack moved to platform `k8s/monitoring` on 2026-10-26**:
kube-prometheus-stack, Alertmanager templates, Grafana/Prometheus ingresses and
the node alert rules (including node health). Woodpecker CI applies that root; a
Helm change needs a manual run on `main` with `ROOT=monitoring`. The Ops dashboard
(Gitea Runner panels for a runner that no longer exists) was deleted the same day,
not moved. The old `abaci-song-doorbell` scrape is no longer declared here.

This root retains the app-side monitoring blocks in `monitoring.tf`:
`helm_release.tempo`, `kubernetes_config_map.grafana_datasource_tempo`,
`null_resource.app_service_monitor`, `kubernetes_config_map.grafana_dashboard_product`,
`kubernetes_config_map.grafana_dashboard_testing`, `kubernetes_deployment.pushgateway`,
`kubernetes_service.pushgateway`, and `null_resource.pushgateway_service_monitor`.
The Claude usage monitor moved to home-infra the same day
(`services/claude-usage-exporter/infra/terraform/`, with its promtool tests, live-verify
script and dashboard tool under `services/claude-usage-exporter/infra/tools/`) and the DNS
probe monitor to netwatch, which already declared its scrape and dashboard; their seven
state records were removed from this root's state. The platform root creates the
`monitoring` namespace used by the resources that stay.

Gitea moved to platform `k8s/gitea` on 2026-10-05 and the Woodpecker server to platform
`k8s/woodpecker` on 2026-10-11 (b8337c4b4). ArgoCD, cert-manager with its two ClusterIssuers,
and the Gitea issue bot moved to platform `k8s/argocd`, `k8s/cert-manager` and
`k8s/claude-issue-bot` on 2026-12-07, by moving their state records; nothing was applied. This
root keeps abaci-app's Application, argocd-image-updater and its `ghcr-registry` Secret.
Apps own their wiring; platform owns the shared capability and contract.
