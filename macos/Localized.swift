import Foundation

/// Texto de la app según el idioma preferido del sistema: español si empieza por «es»; si no, inglés.
func localized(_ spanish: String, _ english: String) -> String {
    (Locale.preferredLanguages.first ?? "es").lowercased().hasPrefix("es") ? spanish : english
}
