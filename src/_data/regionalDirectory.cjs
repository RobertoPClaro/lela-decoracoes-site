const locations = require("./locations.cjs");

const placeByKey = new Map(
  locations.neighborhoods.map((item) => [`${item.citySlug}:${item.name}`, item])
);

function pickPlaces(citySlug, names) {
  return names.map((name) => {
    const found = placeByKey.get(`${citySlug}:${name}`);
    if (!found) {
      throw new Error(`Localidade não encontrada em locations.cjs: ${citySlug}:${name}`);
    }
    return {
      name: found.name,
      slug: found.slug,
      path: found.path,
      type: found.type,
      indexable: Boolean(found.indexable),
      isPickup: found.citySlug === "joinville" && found.slug === "paranaguamirim"
    };
  });
}

const joinvillePreviewMap = {
  "zona-sul": ["Paranaguamirim", "Itinga", "Fátima", "Adhemar Garcia"],
  "centro-entorno": ["Centro", "América", "Bucarein"],
  "zona-leste": ["Aventureiro", "Iririú", "Boa Vista"],
  "zona-norte-pirabeiraba": ["Costa e Silva", "Jardim Paraíso", "Pirabeiraba"],
  "zona-oeste": ["Vila Nova", "Nova Brasília", "Morro do Meio"]
};

const joinvilleZones = [
  {
    id: "zona-sul",
    name: "Região Sul",
    names: [
      "Adhemar Garcia", "Boehmerwald", "Fátima", "Floresta", "Guanabara",
      "Itaum", "Itinga", "Jarivatuba", "João Costa", "Paranaguamirim",
      "Parque Guarani", "Petrópolis", "Profipo", "Santa Catarina", "Ulysses Guimarães"
    ]
  },
  {
    id: "centro-entorno",
    name: "Centro e Entorno",
    names: [
      "América", "Anita Garibaldi", "Atiradores", "Bucarein",
      "Centro", "Glória", "Saguaçu"
    ]
  },
  {
    id: "zona-leste",
    name: "Região Leste",
    names: [
      "Aventureiro", "Boa Vista", "Comasa", "Espinheiros",
      "Iririú", "Jardim Iririú", "Vila Cubatão", "Zona Industrial Tupy"
    ]
  },
  {
    id: "zona-norte-pirabeiraba",
    name: "Região Norte e Pirabeiraba",
    names: [
      "Bom Retiro", "Costa e Silva", "Dona Francisca", "Jardim Paraíso",
      "Jardim Sofia", "Marinas", "Pirabeiraba", "Rio Bonito",
      "Santo Antônio", "Vale Verde", "Zona Industrial Norte"
    ]
  },
  {
    id: "zona-oeste",
    name: "Região Oeste",
    names: [
      "Morro do Meio", "Nova Brasília", "São Marcos", "Vila Nova"
    ]
  }
].map((zone) => {
  const places = pickPlaces("joinville", zone.names);
  const previewSet = new Set(joinvillePreviewMap[zone.id] || []);
  return {
    id: zone.id,
    name: zone.name,
    count: places.length,
    places,
    previews: places.filter((place) => previewSet.has(place.name))
  };
});

const joinvilleAll = joinvilleZones.flatMap((zone) => zone.places);
const expectedJoinville = locations.neighborhoods.filter((n) => n.citySlug === "joinville").length;
if (joinvilleAll.length !== expectedJoinville || new Set(joinvilleAll.map((p) => p.slug)).size !== expectedJoinville) {
  throw new Error(`Divergência no inventário de Joinville: ${joinvilleAll.length} de ${expectedJoinville}`);
}

const araquariEntries = locations.neighborhoods
  .filter((n) => n.citySlug === "araquari")
  .map((item) => ({
    name: item.name,
    slug: item.slug,
    path: item.path,
    type: item.type,
    indexable: Boolean(item.indexable),
    isPickup: false
  }));

const araquariBairrosLista = araquariEntries
  .filter((item) => item.type === "neighborhood")
  .map((item) => ({
    ...item,
    displayName: item.name === "Guamiranga" ? `${item.name}*` : item.name,
    caveat: item.name === "Guamiranga"
  }))
  .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));

const araquariDistrito = araquariEntries
  .filter((item) => item.type === "district")
  .map((item) => ({ ...item, kindLabel: "Distrito" }));

const araquariLocalidades = araquariEntries
  .filter((item) => item.type === "locality")
  .map((item) => ({ ...item, kindLabel: "Localidade" }));

const araquariEmVerificacao = araquariEntries.filter((item) => item.type === "reference");

const araquariHighlightMap = new Map(araquariEntries.map((item) => [item.name, item]));
const araquariHighlights = ["Centro", "Itinga", "Porto Grande", "Corveta", "Colégio Agrícola", "Itapocu"].map(
  (name) => {
    const found = araquariHighlightMap.get(name);
    if (!found) {
      throw new Error(`Destaque de Araquari não encontrado em locations.cjs: ${name}`);
    }
    return {
      name: found.name,
      kindLabel: found.type === "district" ? "distrito" : null
    };
  }
);

module.exports = {
  joinvilleCity: locations.cities.find((c) => c.slug === "joinville"),
  araquariCity: locations.cities.find((c) => c.slug === "araquari"),
  pickupNeighborhood: locations.neighborhoods.find((n) => n.citySlug === "joinville" && n.slug === "paranaguamirim"),
  joinvilleCount: joinvilleAll.length,
  joinvilleZones,
  araquariBairrosLista,
  araquariBairrosCount: araquariBairrosLista.length,
  araquariDistrito,
  araquariLocalidades,
  araquariEmVerificacao,
  araquariHighlights
};
