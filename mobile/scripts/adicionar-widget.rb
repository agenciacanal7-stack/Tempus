# Adiciona ao projeto do Xcode a extensão "ContagemWidget" (Live Activity da contagem regressiva).
# Rode uma vez: ruby mobile/scripts/adicionar-widget.rb  (precisa da gem xcodeproj). É idempotente.
require 'xcodeproj'

raiz = File.expand_path('../ios/App', __dir__)
proj = Xcodeproj::Project.open(File.join(raiz, 'App.xcodeproj'))
app = proj.targets.find { |t| t.name == 'App' }
abort 'alvo App não encontrado' unless app

if proj.targets.any? { |t| t.name == 'ContagemWidget' }
  puts 'ContagemWidget já existe'
  exit 0
end

# Arquivo compartilhado (app + widget) e plugin do app.
shared = proj.main_group.find_subpath('Shared', true)
shared.set_source_tree('<group>'); shared.set_path('Shared')
atributos = shared.new_reference('ContagemAtributos.swift')
app_group = proj.main_group.find_subpath('App', false)
plugin = app_group.new_reference('ContagemAoVivo.swift')
app.add_file_references([atributos, plugin])

# Alvo da extensão.
w = proj.new_target(:app_extension, 'ContagemWidget', :ios, '16.1', nil, :swift)
grupo = proj.main_group.find_subpath('ContagemWidget', true)
grupo.set_source_tree('<group>'); grupo.set_path('ContagemWidget')
codigo = grupo.new_reference('ContagemWidget.swift')
grupo.new_reference('Info.plist')
w.add_file_references([codigo, atributos])
%w[WidgetKit SwiftUI ActivityKit].each { |f| w.add_system_framework(f) }

w.build_configurations.each do |c|
  s = c.build_settings
  s['PRODUCT_BUNDLE_IDENTIFIER'] = 'app.tempus.micael.contagem'
  s['INFOPLIST_FILE'] = 'ContagemWidget/Info.plist'
  s['PRODUCT_NAME'] = '$(TARGET_NAME)'
  s['SWIFT_VERSION'] = '5.0'
  s['IPHONEOS_DEPLOYMENT_TARGET'] = '16.1'
  s['TARGETED_DEVICE_FAMILY'] = '1,2'
  s['MARKETING_VERSION'] = '1.0.1'
  s['CURRENT_PROJECT_VERSION'] = '1'
  s['SKIP_INSTALL'] = 'YES'
  s['GENERATE_INFOPLIST_FILE'] = 'NO'
  s['LD_RUNPATH_SEARCH_PATHS'] = ['$(inherited)', '@executable_path/Frameworks', '@executable_path/../../Frameworks']
  s['CODE_SIGN_STYLE'] = 'Automatic'
end

# Embutir a extensão no app (pasta PlugIns).
app.add_dependency(w)
fase = app.new_copy_files_build_phase('Embed Foundation Extensions')
fase.symbol_dst_subfolder_spec = :plug_ins
bf = fase.add_file_reference(w.product_reference)
bf.settings = { 'ATTRIBUTES' => ['RemoveHeadersOnCopy'] }

proj.save
puts 'ContagemWidget adicionado'
