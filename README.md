# Phantom Arena: Reality Combat

Combate tático em realidade aumentada no navegador, sozinho contra bots ou com até 8 pessoas **no mesmo ambiente**. Só na horizontal. Site estático, sem etapa de build.

## Jogar sozinho
1. Abra o link no celular (Chrome no Android, Safari no iPhone) e toque em **Jogar contra bots**.
2. Escolha modo e dificuldade, depois **Jogar com a câmera** e aceite câmera e movimento.
3. Gire devagar mostrando paredes e móveis: o jogo reconhece sozinho. Toque em **Começar** quando quiser; o reconhecimento continua durante a partida.
Sem câmera por perto? **Treinar sem câmera** usa um ambiente virtual.

## Jogar contra outra pessoa (Duelo, equipes, infecção; sem bots)
1. No primeiro celular: **Criar partida**, **Duelo**, **Abrir sala**. No segundo: QR Code ou **Entrar** e o código.
2. Cada um toca em **Abrir a câmera** no próprio celular. Não há nada para alinhar.
3. O convidado toca em **Estou pronto**; só o dono da sala inicia. Aponte para a pessoa: a mira fica vermelha e o tiro conta.

Como funciona: um detector de pessoas (MediaPipe) roda no próprio celular, a imagem não sai dele. As leituras se alternam entre a imagem inteira e um recorte do centro, onde a pessoa aparece maior; se o detector travar, ele é reaberto sozinho. O aparelho informa quem estava na mira; o anfitrião confere cadência, munição, vida e dano. Antes de iniciar, uma pessoa registra a roupa de cada um na sala de espera, apontando e tocando no nome.

## Jogar juntos contra bots
Os bots precisam estar no mesmo lugar para todos, então aqui há alinhamento: o anfitrião abre a câmera em **Automático**; o convidado encosta o celular no dele e os dois andam dois passos. Alternativas: dois pontos no chão com um terceiro de conferência, ou `marcador.html` impresso (quadrado preto com 15 cm).

## Arquitetura
| Parte | Onde |
|---|---|
| Rastreamento: WebXR (Android), 8th Wall SLAM (iPhone), giroscópio, treino | `js/ar/` |
| Mundo, navegação, cobertura, bots, combate | `js/sim/` (JS puro, roda em Node) |
| Autoridade da partida, no aparelho anfitrião | `js/host.js` |
| WebRTC (PeerJS) com relay MQTT cifrado de reserva | `js/net/net.js` |
| Armas, mãos, soldados, efeitos, som | `js/art/`, `assets/` |
| Interface e identificação acima da cabeça | `js/app.js`, `js/ui/` |

## Testes
`node test/sim-all.mjs`, `node test/host-test.mjs`, `node test/net-test.mjs rtc`, `node test/ui-solo.mjs`, `node test/mp.mjs`, `node test/align.mjs`, `node test/vision.mjs [who|main]`, `node test/duel.mjs`, `node test/zoompage.mjs`, `node test/viewmodel.mjs`, `node test/store.mjs [main|shop|copy|room|old]`, `node test/audio.mjs`, `node test/ttk.mjs`, `node test/store.mjs`. A auditoria independente está em `test/audit/`. Os de navegador usam Playwright.

## Limitações conhecidas
- O relay de reserva cifra o tráfego com uma chave derivada do código da sala. Quem tem o código e altera o próprio programa consegue se passar por outro convidado nesse caminho. Jogue com pessoas de confiança.
- O anfitrião é um dos celulares: se ele fechar o jogo, a partida acaba. Em segundo plano, ela para.
- Quem não foi registrado aparece como NÃO JOGA e não toma dano. O reconhecimento é pelas cores da roupa: roupas muito parecidas (dois ternos escuros, por exemplo) confundem. Ao iniciar sem registrar, a pessoa maior na imagem vale como adversário. A arma não sabe de onde veio o tiro recebido.
- No giroscópio, contra bots, não há deslocamento: cada pessoa joga parada no lugar.
- No iPhone, o reconhecimento usa pontos visuais: paredes lisas, sem quadros nem textura, podem não ser encontradas. Há correção à mão.
- No giroscópio não há reconhecimento do ambiente.

Licenças de modelos, sons e bibliotecas: `assets/CREDITS.md`.

## Usuário, pontos e loja

Nome, nível, pontos, personagens, máscaras, armas e roupas ficam no navegador (`js/profile.js`, sem servidor). Preços em `PRICES`, `UNIFORMS`, `CHARS` e `FACES`; pontos por partida em `record()`. Em **Perfil > Guardar cópia** sai um link que leva o usuário para outro celular.
