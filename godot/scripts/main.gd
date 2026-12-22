extends Node2D
## Aldeia Viva — protótipo visual Godot.
## O motor de simulação continua em TypeScript (worker + Neon); o Godot é
## apenas o renderizador. Na web, lê `window.aldeiaStateJson` (JSON do
## WorldState resumido) via JavaScriptBridge. Sem ponte, usa dados demo
## da fundação: praça + 2 casas + 2 casais de colonos.

const W := 1152.0
const H := 648.0

var t := 0.0
var village_name := "Valadares"
var generation_label := "1.ª geração · ano 1"
var colonists: Array[Dictionary] = []
var trees: Array[Vector2] = []
var birds: Array[Dictionary] = []
var rng := RandomNumberGenerator.new()
var font: Font

const PRACA := Vector2(576, 330)
const HOUSES := [Vector2(400, 250), Vector2(750, 250)]
const NAMES := ["Rosa", "Zé Manel", "Helena", "André"]
const COLORS := [
	Color(0.85, 0.35, 0.45), Color(0.25, 0.45, 0.80),
	Color(0.95, 0.65, 0.25), Color(0.35, 0.65, 0.40),
]

func _ready() -> void:
	rng.seed = 20261222
	font = ThemeDB.fallback_font
	for i in NAMES.size():
		var home: Vector2 = HOUSES[i / 2] + Vector2(-30 + (i % 2) * 60, 70)
		colonists.append({
			"name": NAMES[i], "color": COLORS[i], "pos": home,
			"target": PRACA + Vector2(rng.randf_range(-70, 70), rng.randf_range(-30, 40)),
			"speed": rng.randf_range(38.0, 55.0), "phase": rng.randf() * TAU,
			"wait": rng.randf_range(0.0, 2.0),
		})
	for i in 46:
		var p := Vector2(rng.randf_range(30, W - 30), rng.randf_range(40, H - 60))
		if p.distance_to(PRACA) > 150.0:
			trees.append(p)
	for i in 7:
		birds.append({"pos": Vector2(rng.randf_range(0, W), rng.randf_range(40, 150)),
			"speed": rng.randf_range(30.0, 55.0), "phase": rng.randf() * TAU})
	_poll_js_state()

func _poll_js_state() -> void:
	if not OS.has_feature("web"):
		return
	var js := JavaScriptBridge.get_interface("window")
	if js == null:
		return
	var raw = js.aldeiaStateJson
	if raw == null or str(raw) == "":
		return
	var parsed = JSON.parse_string(str(raw))
	if parsed is Dictionary:
		village_name = str(parsed.get("name", village_name))
		generation_label = str(parsed.get("generation", generation_label))
		var residents = parsed.get("residents", [])
		if residents is Array and residents.size() > 0:
			for i in mini(residents.size(), colonists.size()):
				if residents[i] is Dictionary:
					colonists[i]["name"] = str(residents[i].get("name", colonists[i]["name"]))

func _process(delta: float) -> void:
	t += delta
	for c in colonists:
		if c["wait"] > 0.0:
			c["wait"] -= delta
			continue
		var to_target: Vector2 = c["target"] - c["pos"]
		if to_target.length() < 6.0:
			var spots := [PRACA, HOUSES[0] + Vector2(0, 80), HOUSES[1] + Vector2(0, 80),
				Vector2(300, 470), Vector2(850, 470)]
			c["target"] = spots[rng.randi() % spots.size()] + Vector2(
				rng.randf_range(-60, 60), rng.randf_range(-25, 35))
			c["wait"] = rng.randf_range(1.0, 4.0)
		else:
			c["pos"] += to_target.normalized() * c["speed"] * delta
			c["phase"] += delta * 9.0
	for b in birds:
		b["pos"].x += b["speed"] * delta
		b["pos"].y += sin(t * 2.0 + b["phase"]) * 12.0 * delta
		if b["pos"].x > W + 30.0:
			b["pos"].x = -30.0
			b["pos"].y = rng.randf_range(40, 150)
	queue_redraw()

func _draw() -> void:
	# Relva limpa: base + manchas suaves (sem ruído/"lixo na lente")
	draw_rect(Rect2(0, 0, W, H), Color(0.58, 0.76, 0.50))
	for i in 12:
		var p := Vector2(fmod(i * 331.0, W), fmod(i * 197.0, H))
		draw_circle(p, 90.0 + fmod(i * 53.0, 70.0), Color(0.62, 0.79, 0.53, 0.5))
	# Caminhos de terra casa -> praça
	for house in HOUSES:
		draw_line(house + Vector2(0, 45), PRACA, Color(0.78, 0.68, 0.52), 16.0, true)
	# Praça simples (dia 1: sem fonte/candeeiros/campo)
	draw_circle(PRACA, 86.0, Color(0.82, 0.74, 0.60))
	draw_arc(PRACA, 86.0, 0, TAU, 48, Color(0.70, 0.60, 0.46), 3.0, true)
	draw_string(font, PRACA + Vector2(-52, 108), "Praça da Aldeia",
		HORIZONTAL_ALIGNMENT_LEFT, -1, 16, Color(0.25, 0.22, 0.18))
	for house in HOUSES:
		_draw_house(house)
	# Árvores a balançar ao vento
	var sorted_trees := trees.duplicate()
	sorted_trees.sort_custom(func(a, b): return a.y < b.y)
	for i in sorted_trees.size():
		_draw_tree(sorted_trees[i], i)
	# Colonos (ordenados por Y)
	var sorted := colonists.duplicate()
	sorted.sort_custom(func(a, b): return a["pos"].y < b["pos"].y)
	for c in sorted:
		_draw_colonist(c)
	# Pássaros
	for b in birds:
		var flap := sin(t * 10.0 + b["phase"]) * 4.0
		var p: Vector2 = b["pos"]
		draw_line(p + Vector2(-8, flap), p, Color(0.2, 0.2, 0.25), 2.0, true)
		draw_line(p, p + Vector2(8, flap), Color(0.2, 0.2, 0.25), 2.0, true)
	# Cabeçalho
	draw_rect(Rect2(0, 0, W, 46), Color(0, 0, 0, 0.35))
	draw_string(font, Vector2(18, 30), "%s  ·  🌱 %s  ·  protótipo Godot" % [village_name, generation_label],
		HORIZONTAL_ALIGNMENT_LEFT, -1, 20, Color.WHITE)

func _draw_house(p: Vector2) -> void:
	draw_rect(Rect2(p + Vector2(-46, -6), Vector2(92, 56)), Color(0.96, 0.92, 0.84))
	var roof := PackedVector2Array([p + Vector2(-54, -6), p + Vector2(0, -44), p + Vector2(54, -6)])
	draw_colored_polygon(roof, Color(0.72, 0.32, 0.24))
	draw_rect(Rect2(p + Vector2(-10, 18), Vector2(20, 32)), Color(0.45, 0.30, 0.20))
	draw_rect(Rect2(p + Vector2(-36, 10), Vector2(16, 16)), Color(0.65, 0.80, 0.90))
	draw_rect(Rect2(p + Vector2(20, 10), Vector2(16, 16)), Color(0.65, 0.80, 0.90))

func _draw_tree(p: Vector2, i: int) -> void:
	var sway := sin(t * 1.4 + i * 1.7) * 3.0
	draw_line(p, p + Vector2(sway * 0.4, -26), Color(0.42, 0.30, 0.20), 5.0, true)
	draw_circle(p + Vector2(sway, -40), 24.0, Color(0.30, 0.55, 0.32))
	draw_circle(p + Vector2(sway - 14, -28), 16.0, Color(0.36, 0.62, 0.36))
	draw_circle(p + Vector2(sway + 14, -28), 16.0, Color(0.34, 0.58, 0.34))

func _draw_colonist(c: Dictionary) -> void:
	var p: Vector2 = c["pos"]
	var walking: bool = c["wait"] <= 0.0
	var bob := absf(sin(c["phase"])) * 3.0 if walking else sin(t * 2.0 + c["phase"]) * 0.8
	var leg := sin(c["phase"]) * 7.0 if walking else 0.0
	# sombra
	draw_circle(p + Vector2(0, 2), 11.0, Color(0, 0, 0, 0.18))
	# pernas
	draw_line(p + Vector2(0, -14 - bob), p + Vector2(leg, 0), Color(0.25, 0.25, 0.35), 4.0, true)
	draw_line(p + Vector2(0, -14 - bob), p + Vector2(-leg, 0), Color(0.25, 0.25, 0.35), 4.0, true)
	# corpo
	draw_line(p + Vector2(0, -32 - bob), p + Vector2(0, -14 - bob), c["color"], 11.0, true)
	# braços a balançar
	var arm := -leg * 0.8
	draw_line(p + Vector2(0, -28 - bob), p + Vector2(arm, -16 - bob), c["color"].darkened(0.15), 4.0, true)
	draw_line(p + Vector2(0, -28 - bob), p + Vector2(-arm, -16 - bob), c["color"].darkened(0.15), 4.0, true)
	# cabeça
	draw_circle(p + Vector2(0, -40 - bob), 8.0, Color(0.96, 0.80, 0.66))
	draw_arc(p + Vector2(0, -42 - bob), 8.0, PI, TAU, 16, Color(0.30, 0.22, 0.16), 4.0, true)
	# nome
	var name: String = c["name"]
	var w := font.get_string_size(name, HORIZONTAL_ALIGNMENT_LEFT, -1, 14).x
	draw_string(font, p + Vector2(-w / 2.0, -54 - bob), name,
		HORIZONTAL_ALIGNMENT_LEFT, -1, 14, Color(0.18, 0.16, 0.14))
