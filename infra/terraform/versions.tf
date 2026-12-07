terraform {
  required_version = ">= 1.0"

  # State is the Secret `tfstate-default-abaci-one` in the `abaci-one-tfstate`
  # namespace, with the lock as a Lease beside it. Not in `abaci`: this root
  # declares that namespace. Supply the kubeconfig via KUBE_CONFIG_PATH.
  backend "kubernetes" {
    secret_suffix = "abaci-one"
    namespace     = "abaci-one-tfstate"
  }

  required_providers {
    kubernetes = {
      source  = "hashicorp/kubernetes"
      version = "~> 2.25"
    }
    helm = {
      source  = "hashicorp/helm"
      version = "~> 2.12"
    }
    null = {
      source  = "hashicorp/null"
      version = "~> 3.2"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.6"
    }
    time = {
      source  = "hashicorp/time"
      version = "~> 0.10"
    }
    google = {
      source  = "hashicorp/google"
      version = "~> 6.0"
    }
    stripe = {
      source  = "lukasaron/stripe"
      version = "~> 3.4"
    }
  }
}
