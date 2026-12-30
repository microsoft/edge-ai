mock_provider "azapi" {}

mock_provider "azurerm" {}

variables {
  resource_group = {
    id   = "/subscriptions/11111111-1111-1111-1111-111111111111/resourceGroups/rg-registry-test"
    name = "rg-registry-test"
  }

  resource_group_name = "rg-registry-test"
  resource_prefix     = "edge"
  environment         = "test"
  instance            = "001"
  location            = "eastus"

  description                         = null
  should_enable_public_network_access = false
  should_enable_private_endpoint      = false

  storage_account            = null
  acr                        = null
  private_endpoint_subnet_id = null
  api_dns_zone_id            = null
}

run "registry_default_contract" {
  command = plan

  module {
    source = "./modules/registry"
  }

  assert {
    condition     = azapi_resource.machine_learning_registry.type == "Microsoft.MachineLearningServices/registries@2025-07-01-preview"
    error_message = "Registry API version must remain unchanged."
  }

  assert {
    condition     = try(one(azapi_resource.machine_learning_registry.identity).type == "SystemAssigned", false)
    error_message = "Registry must preserve its system-assigned identity."
  }

  assert {
    condition = jsonencode(azapi_resource.machine_learning_registry.body) == jsonencode({
      kind = "Registry"
      properties = {
        publicNetworkAccess = "Disabled"
        regionDetails = [{
          location              = "eastus"
          acrDetails            = []
          storageAccountDetails = []
        }]
      }
    })
    error_message = "Default registry request body has changed."
  }

  assert {
    condition     = length(azurerm_private_endpoint.registry_pe) == 0
    error_message = "Private endpoint must remain optional."
  }

  assert {
    condition     = length(azurerm_private_dns_a_record.registry_endpoint) == 0
    error_message = "DNS record must not exist without a private endpoint."
  }
}

run "legacy_description_contract" {
  command = plan

  module {
    source = "./modules/registry"
  }

  variables {
    description = "legacy-description-regression-marker"
  }

  assert {
    condition = !contains(
      keys(azapi_resource.machine_learning_registry.body.properties),
      "description"
    )
    error_message = "Unsupported description must not enter the API body."
  }

  assert {
    condition = jsonencode(azapi_resource.machine_learning_registry.body) == jsonencode({
      kind = "Registry"
      properties = {
        publicNetworkAccess = "Disabled"
        regionDetails = [{
          location              = "eastus"
          acrDetails            = []
          storageAccountDetails = []
        }]
      }
    })
    error_message = "Legacy description must not alter the request body."
  }
}

run "public_network_positive_control" {
  command = plan

  module {
    source = "./modules/registry"
  }

  variables {
    should_enable_public_network_access = true
  }

  assert {
    condition = jsonencode(azapi_resource.machine_learning_registry.body) == jsonencode({
      kind = "Registry"
      properties = {
        publicNetworkAccess = "Enabled"
        regionDetails = [{
          location              = "eastus"
          acrDetails            = []
          storageAccountDetails = []
        }]
      }
    })
    error_message = "Enabling public access must change only the expected property."
  }
}

run "existing_storage_and_acr_contract" {
  command = plan

  module {
    source = "./modules/registry"
  }

  variables {
    storage_account = {
      id   = "/subscriptions/11111111-1111-1111-1111-111111111111/resourceGroups/rg-registry-test/providers/Microsoft.Storage/storageAccounts/stregistrytest"
      name = "stregistrytest"
    }

    acr = {
      id   = "/subscriptions/11111111-1111-1111-1111-111111111111/resourceGroups/rg-registry-test/providers/Microsoft.ContainerRegistry/registries/acrregistrytest"
      name = "acrregistrytest"
    }
  }

  assert {
    condition = jsonencode(azapi_resource.machine_learning_registry.body) == jsonencode({
      kind = "Registry"
      properties = {
        publicNetworkAccess = "Disabled"
        regionDetails = [{
          location = "eastus"
          acrDetails = [{
            systemCreatedAcrAccount = {
              armResourceId = {
                resourceId = var.acr.id
              }
            }
          }]
          storageAccountDetails = [{
            systemCreatedStorageAccount = {
              armResourceId = {
                resourceId = var.storage_account.id
              }
            }
          }]
        }]
      }
    })
    error_message = "Registry must preserve the exact existing ACR and storage resource IDs."
  }
}

run "private_endpoint_contract" {
  command = plan

  module {
    source = "./modules/registry"
  }

  variables {
    should_enable_private_endpoint = true

    private_endpoint_subnet_id = "/subscriptions/11111111-1111-1111-1111-111111111111/resourceGroups/rg-registry-test/providers/Microsoft.Network/virtualNetworks/vnet-test/subnets/private"

    api_dns_zone_id = "/subscriptions/11111111-1111-1111-1111-111111111111/resourceGroups/rg-registry-test/providers/Microsoft.Network/privateDnsZones/privatelink.api.azureml.ms"
  }

  assert {
    condition     = length(azurerm_private_endpoint.registry_pe) == 1
    error_message = "Exactly one private endpoint must be planned."
  }

  assert {
    condition     = length(azurerm_private_dns_a_record.registry_endpoint) == 1
    error_message = "Exactly one registry DNS record must be planned."
  }

  assert {
    condition     = azurerm_private_endpoint.registry_pe[0].subnet_id == var.private_endpoint_subnet_id
    error_message = "Private endpoint subnet must remain unchanged."
  }

  assert {
    condition     = toset(azurerm_private_endpoint.registry_pe[0].private_service_connection[0].subresource_names) == toset(["amlregistry"])
    error_message = "Registry private endpoint must target amlregistry."
  }

  assert {
    condition     = azurerm_private_dns_a_record.registry_endpoint[0].private_dns_zone_id == var.api_dns_zone_id
    error_message = "Registry DNS record must use the supplied private DNS zone."
  }

  assert {
    condition     = azapi_resource.machine_learning_registry.body.properties.publicNetworkAccess == "Disabled"
    error_message = "Private endpoint creation must not enable public access."
  }
}
