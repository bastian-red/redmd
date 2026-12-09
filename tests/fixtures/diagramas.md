# Matriz de diagramas Mermaid

Cada bloque debe renderizar sin error en la vista previa y exportarse como SVG.

## Flowchart

```mermaid
flowchart LR
  A[Inicio] --> B{¿Funciona?}
  B -->|Sí: listo| C[Listo]
  B -->|No| A
```

## Secuencia

```mermaid
sequenceDiagram
  participant P as Primário
  P->>S: heartbeat: ok
  S-->>P: ack
```

## Clases (etiqueta con dos «:»)

```mermaid
classDiagram
  class Nodo {
    +String id
    +enviar(msg) bool
  }
  Nodo <|-- Primario
  Primario --> Nodo : réplica: síncrona
  Nodo : +recibir(msg) bool
  note for Nodo "nota: con dos puntos"
  classDef rojo fill:#f88,stroke:#333
  class Primario:::rojo
```

## Estados v2 (caso reportado: etiqueta con dos «:»)

```mermaid
stateDiagram-v2
  direction LR
  [*] --> Seguidor
  Seguidor --> Candidato : timeout
  Candidato --> Lider : votos: mayoría
  Lider --> Seguidor : Recebe heartbeat do primário: segue-o e aplica o log
  Seguidor : Recebe heartbeat do primário: segue-o
  note right of Lider : envía heartbeat: cada 50 ms
```

## Estados v2 (compuesto, fork, choice, concurrencia, classDef)

```mermaid
stateDiagram-v2
  [*] --> Idle
  state "Esperando entrada" as Idle
  Idle --> Proc : evento / acción
  state Proc {
    [*] --> A
    A --> B
    B --> [*]
    --
    [*] --> C
  }
  state fork_state <<fork>>
  Proc --> fork_state
  fork_state --> X
  fork_state --> Y
  state join_state <<join>>
  X --> join_state
  Y --> join_state
  state if_state <<choice>>
  join_state --> if_state
  if_state --> [*] : ok
  if_state --> Idle : reintentar
  note left of Idle
    Nota de varias líneas
    con dos puntos: aquí: y aquí
  end note
  Idle --> Idle : ver https://mermaid.js.org
  classDef malo fill:#f88
  class Y malo
```

## Estados v1

```mermaid
stateDiagram
  [*] --> Quieto
  Quieto --> Moviendo : arranca: ya
  Moviendo --> [*]
```

## Entidad-relación

```mermaid
erDiagram
  CLIENTE ||--o{ PEDIDO : realiza
  PEDIDO ||--|{ LINEA : contiene
  CLIENTE {
    string nombre
    string email PK
  }
```

## Gantt

```mermaid
gantt
  title Plan
  dateFormat YYYY-MM-DD
  section Fase 1
  Diseño :a1, 2026-01-01, 10d
  Código :after a1, 20d
```

## Torta

```mermaid
pie title Lenguajes
  "Python" : 60
  "JS" : 40
```

## Journey

```mermaid
journey
  title Día
  section Mañana
    Café: 5: Yo
    Correo: 2: Yo
```

## Git

```mermaid
gitGraph
  commit
  branch dev
  checkout dev
  commit
  checkout main
  merge dev
```

## Mindmap

```mermaid
mindmap
  root((Red.MD))
    Vista previa
    Exportar
      PDF
      PNG
```

## Timeline

```mermaid
timeline
  title Historia
  2024 : Idea
  2025 : Versión 1.0
  2026 : Versión 1.1
```

## Cuadrantes

```mermaid
quadrantChart
  title Prioridad
  x-axis Bajo --> Alto
  y-axis Bajo --> Alto
  quadrant-1 Hacer ya
  A: [0.3, 0.6]
  B: [0.8, 0.9]
```

## Requisitos

```mermaid
requirementDiagram
  requirement req1 {
    id: 1
    text: exportar por páginas
    risk: medium
    verifymethod: test
  }
  element app {
    type: software
  }
  app - satisfies -> req1
```

## Sankey

```mermaid
sankey-beta
  Origen,Destino A,10
  Origen,Destino B,5
```

## XY

```mermaid
xychart-beta
  title "Ventas"
  x-axis [ene, feb, mar]
  y-axis "Unidades" 0 --> 100
  bar [20, 50, 80]
  line [20, 50, 80]
```

## Bloques

```mermaid
block-beta
  columns 3
  a b c
  d["Ancho"]:3
```

## C4

```mermaid
C4Context
  title Sistema
  Person(u, "Usuario")
  System(s, "Red.MD")
  Rel(u, s, "Usa")
```

## Paquete

```mermaid
packet-beta
  0-15: "Puerto origen"
  16-31: "Puerto destino"
```

## Arquitectura

```mermaid
architecture-beta
  group api(cloud)[API]
  service db(database)[Base] in api
  service server(server)[Servidor] in api
  db:L -- R:server
```

## Kanban

```mermaid
kanban
  todo[Por hacer]
    t1[Tarea uno]
  done[Hecho]
    t2[Tarea dos]
```

## Radar

```mermaid
radar-beta
  axis a["Velocidad"], b["Calidad"], c["Costo"]
  curve x["Red.MD"]{4, 5, 3}
```

## Treemap

```mermaid
treemap-beta
"Raíz"
    "Rama A"
        "Hoja 1": 10
        "Hoja 2": 20
    "Rama B": 15
```
