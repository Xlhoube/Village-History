extends Node2D
## Aldeia Viva — camada visual Godot com arte ilustrada (assets/ gerados por
## tools/make_art.py). O motor continua em TypeScript; aqui só se desenha.
## Na web lê `window.aldeiaStateJson` via JavaScriptBridge; sem ponte mostra
## a fundação demo: mar, praça de calçada, 2 casas caiadas, 2 casais.

const W := 1152.0
const H := 648.0
const PRACA := Vector2(640, 372)
const HOUSES := [Vector2(425, 332), Vector2(838, 324)]

const TEX_FUNDO := preload("res://assets/fundo.png")
const TEX_CASA := [preload("res://assets/casa1.png"), preload("res://assets/casa2.png")]
const TEX_ARVORES := {
	"pinheiro": preload("res://assets/pinheiro.png"),
	"oliveira": preload("res://assets/oliveira.png"),
	"frondosa": preload("res://assets/frondosa.png"),
}
const TEX_ARBUSTO := preload("res://assets/arbusto.png")
const TEX_ROCHAS := preload("res://assets/rochas.png")
const TEX_PROPS := preload("res://assets/props.png")
const TEX_VEDACAO := preload("res://assets/vedacao.png")
const TEX_TUFO := preload("res://assets/tufo.png")
const TEX_COLONOS := [
	preload("res://assets/colono_rosa.png"),
	preload("res://assets/colono_zemanel.png"),
	preload("res://assets/colono_helena.png"),
	preload("res://assets/colono_andre.png"),
]
const NAMES := ["Rosa", "Zé Manel", "Helena", "André"]

var t := 0.0
var village_name := "Valadares"
var generation_label := "1.ª geração · ano 1"
var colonists: Array[Dictionary] = []
var scenery: Array[Dictionary] = []  # {tex, pos(base), scale, sway, phase}
var birds: Array[Dictionary] = []
var rng := RandomNumberGenerator.new()
var font: Font

func _ready() -> void:
	rng.seed = 20261222
	font = ThemeDB.fallback_font
	_build_scenery()
	for i in NAMES.size():
		var home: Vector2 = HOUSES[i / 2] + Vector2(-34 + (i % 2) * 68, 26)
		colonists.append({
			"name": NAMES[i], "tex": TEX_COLONOS[i], "pos": home,
			"target": PRACA + Vector2(rng.randf_range(-90, 90), rng.randf_range(-34, 44)),
			"speed": rng.randf_range(42.0, 58.0), "phase": rng.randf() * 4.0,
			"wait": rng.randf_range(0.0, 1.6), "facing": 1.0,
		})
	for i in 6:
		birds.append({"pos": Vector2(rng.randf_range(0, W), rng.randf_range(36, 140)),
			"speed": rng.randf_range(34.0, 58.0), "phase": rng.randf() * TAU})
	_poll_js_state()
	if "--capture" in OS.get_cmdline_user_args():
		for i in 110:
			await get_tree().process_frame
		get_viewport().get_texture().get_image().save_png("/tmp/godot-arte.png")
		get_tree().quit()

func _add(tex: Texture2D, pos: Vector2, scale := 1.0, sway := 0.0) -> void:
	scenery.append({"tex": tex, "pos": pos, "scale": scale, "sway": sway,
		"phase": rng.randf() * TAU})

func _build_scenery() -> void:
	# árvores (pinheiros junto ao mar, oliveiras/frondosas no interior)
	_add(TEX_ARVORES["pinheiro"], Vector2(268, 210), 1.05, 0.012)
	_add(TEX_ARVORES["pinheiro"], Vector2(300, 520), 0.92, 0.012)
	_add(TEX_ARVORES["pinheiro"], Vector2(1064, 190), 1.1, 0.012)
	_add(TEX_ARVORES["frondosa"], Vector2(628, 196), 0.95, 0.016)
	_add(TEX_ARVORES["frondosa"], Vector2(1018, 452), 1.08, 0.016)
	_add(TEX_ARVORES["frondosa"], Vector2(356, 606), 0.9, 0.016)
	_add(TEX_ARVORES["oliveira"], Vector2(952, 596), 0.98, 0.014)
	_add(TEX_ARVORES["oliveira"], Vector2(512, 128), 0.8, 0.014)
	_add(TEX_ARVORES["oliveira"], Vector2(1086, 330), 0.86, 0.014)
	# casas e adereços de fundação
	_add(TEX_CASA[0], HOUSES[0], 0.98)
	_add(TEX_CASA[1], HOUSES[1], 0.98)
	_add(TEX_PROPS, Vector2(552, 322), 0.9)
	_add(TEX_PROPS, Vector2(724, 316), 0.8)
	_add(TEX_VEDACAO, Vector2(392, 452), 1.0)
	_add(TEX_VEDACAO, Vector2(872, 444), 1.0)
	_add(TEX_ROCHAS, Vector2(238, 392), 0.9)
	_add(TEX_ROCHAS, Vector2(1096, 560), 1.05)
	for p in [Vector2(500, 452), Vector2(792, 462), Vector2(330, 330),
			Vector2(936, 300), Vector2(596, 560), Vector2(700, 150)]:
		_add(TEX_ARBUSTO, p, rng.randf_range(0.8, 1.1), 0.02)
	for i in 34:
		var p := Vector2(rng.randf_range(240, W - 24), rng.randf_range(70, H - 16))
		if p.distance_to(PRACA) > 185.0:
			_add(TEX_TUFO, p, rng.randf_range(0.7, 1.15), 0.05)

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
		if residents is Array:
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
		if to_target.length() < 7.0:
			var spots := [PRACA, HOUSES[0] + Vector2(0, 44), HOUSES[1] + Vector2(0, 44),
				Vector2(330, 452), Vector2(920, 478), Vector2(640, 540)]
			c["target"] = spots[rng.randi() % spots.size()] + Vector2(
				rng.randf_range(-70, 70), rng.randf_range(-24, 34))
			c["wait"] = rng.randf_range(1.2, 4.5)
		else:
			c["pos"] += to_target.normalized() * c["speed"] * delta
			c["phase"] += delta * 6.4
			if absf(to_target.x) > 4.0:
				c["facing"] = signf(to_target.x)
	for b in birds:
		b["pos"].x += b["speed"] * delta
		b["pos"].y += sin(t * 1.8 + b["phase"]) * 11.0 * delta
		if b["pos"].x > W + 40.0:
			b["pos"] = Vector2(-40, rng.randf_range(36, 140))
	queue_redraw()

func _draw() -> void:
	draw_texture(TEX_FUNDO, Vector2.ZERO)
	_draw_sea()
	# tudo ordenado pela base (profundidade)
	var items: Array[Dictionary] = scenery.duplicate()
	for c in colonists:
		items.append({"colonist": c, "pos": c["pos"]})
	items.sort_custom(func(a, b): return a["pos"].y < b["pos"].y)
	for it in items:
		if it.has("colonist"):
			_draw_colonist(it["colonist"])
		else:
			_draw_sprite(it)
	_draw_smoke()
	_draw_birds()
	_draw_cloud_shadows()
	# luz quente + vinheta
	draw_rect(Rect2(0, 0, W, H), Color(1.0, 0.86, 0.62, 0.055))
	for i in 26:
		var a := 0.16 * (1.0 - i / 26.0)
		draw_rect(Rect2(0, H - i * 3, W, 3), Color(0.16, 0.2, 0.12, a * 0.5))
		draw_rect(Rect2(0, i * 2, W, 2), Color(0.16, 0.2, 0.12, a * 0.35))
	# cabeçalho
	draw_rect(Rect2(0, 0, W, 48), Color(0.10, 0.14, 0.12, 0.55))
	draw_string(font, Vector2(20, 32), "%s  ·  %s  ·  protótipo Godot" % [village_name, generation_label],
		HORIZONTAL_ALIGNMENT_LEFT, -1, 21, Color(1, 0.98, 0.92))

func _draw_sprite(it: Dictionary) -> void:
	var tex: Texture2D = it["tex"]
	var size := tex.get_size() * float(it["scale"])
	var sway := sin(t * 1.25 + float(it["phase"])) * float(it["sway"])
	draw_set_transform(it["pos"], sway, Vector2.ONE)
	draw_texture_rect(tex, Rect2(-size.x / 2.0, -size.y, size.x, size.y), false)
	draw_set_transform(Vector2.ZERO, 0.0, Vector2.ONE)

func _draw_colonist(c: Dictionary) -> void:
	var walking: bool = c["wait"] <= 0.0
	var frame := int(c["phase"]) % 4 if walking else 0
	var breathe := 0.0 if walking else sin(t * 2.1 + c["phase"]) * 1.2
	draw_set_transform(c["pos"] + Vector2(0, breathe), 0.0, Vector2(c["facing"] * 1.12, 1.12))
	draw_texture_rect_region(c["tex"], Rect2(-32, -84, 64, 84), Rect2(frame * 64, 0, 64, 84))
	draw_set_transform(Vector2.ZERO, 0.0, Vector2.ONE)
	# nome com fundo legível
	var name: String = c["name"]
	var tw := font.get_string_size(name, HORIZONTAL_ALIGNMENT_LEFT, -1, 15).x
	var p: Vector2 = c["pos"] + Vector2(-tw / 2.0 - 7, -112 + breathe)
	draw_rect(Rect2(p, Vector2(tw + 14, 21)), Color(0.12, 0.14, 0.11, 0.55))
	draw_string(font, p + Vector2(7, 16), name, HORIZONTAL_ALIGNMENT_LEFT, -1, 15,
		Color(1, 0.98, 0.92))

func _draw_sea() -> void:
	# espuma animada + brilhos na água
	for k in 3:
		var line := PackedVector2Array()
		for y in range(0, int(H) + 40, 36):
			var x := 150.0 + 26.0 * sin(y / 90.0) + k * 13.0 \
				+ 7.0 * sin(t * 1.1 + y / 64.0 + k * 1.7)
			line.append(Vector2(x, y))
		draw_polyline(line, Color(0.96, 0.99, 0.98, 0.5 - k * 0.14), 4.0 - k, true)
	for i in 26:
		var y := fmod(i * 173.0 + t * 9.0, H)
		var x := 18.0 + fmod(i * 61.0, 118.0)
		var tw := 0.5 + 0.5 * sin(t * 2.4 + i * 2.1)
		draw_line(Vector2(x, y), Vector2(x + 7.0 + tw * 8.0, y),
			Color(0.85, 0.95, 0.97, 0.08 + tw * 0.18), 2.4, true)

func _draw_smoke() -> void:
	for base in [Vector2(468, 140), Vector2(792, 132)]:
		for i in 9:
			var life := fmod(t * 0.14 + i / 9.0, 1.0)
			var p: Vector2 = base + Vector2(life * 44.0 + sin(life * 9.0 + i) * 5.0, -life * 74.0)
			var r := 5.0 + life * 17.0
			draw_circle(p, r, Color(0.96, 0.96, 0.94, 0.30 * (1.0 - life)))

func _draw_birds() -> void:
	for b in birds:
		var p: Vector2 = b["pos"]
		var flap := sin(t * 9.0 + b["phase"]) * 5.0
		var col := Color(0.16, 0.2, 0.26, 0.85)
		draw_line(p + Vector2(-11, flap), p + Vector2(-2, -1), col, 2.6, true)
		draw_line(p + Vector2(11, flap), p + Vector2(2, -1), col, 2.6, true)
		draw_circle(p, 3.0, col)

func _draw_cloud_shadows() -> void:
	for i in 3:
		var x := fmod(i * 470.0 + t * 13.0, W + 420.0) - 210.0
		var y := 120.0 + i * 190.0
		draw_circle(Vector2(x, y), 130.0, Color(0.14, 0.24, 0.16, 0.07))
		draw_circle(Vector2(x + 90, y + 24), 90.0, Color(0.14, 0.24, 0.16, 0.06))
