"""Official minibus fares, transcribed from assets/fare_table.pdf.

Source: Saint Lucia Statutory Instrument 2022 No. 77, Motor Vehicles and Road
Traffic (Public Omnibus Fares) (Amendment) Regulations, in force 4 July 2022.

Each row: (origin cell, destination cell, [adult, secondary student in uniform,
primary student in uniform or child under 10, night-time]) in EC$.
A cell may name several places separated by "/" - the row applies to each.
Rows are copied as printed, including any oddities.

Route 1A is handled by the stop-level rules in js/route-query-core.js.
"""

FARE_TABLES = {
    "1B": [
        ("Castries", "Babonneau", [2.75, 2.25, 1.50, 4.00]),
        ("Castries", "Paix Bouche/La Croix", [3.00, 2.25, 1.75, 4.50]),
        ("Castries", "La Guerre", [3.25, 2.50, 2.00, 4.75]),
        ("Castries", "Cabishe Junction", [2.50, 2.00, 1.50, 3.75]),
        ("Castries", "Inner Cabishe", [3.00, 2.50, 2.00, 4.25]),
        ("Castries", "Union/Balata", [2.25, 1.75, 1.25, 3.25]),
        ("Castries", "Plateau/Monier", [3.25, 2.50, 1.75, 4.75]),
        ("Castries", "Morne Citron", [3.50, 2.75, 2.00, 5.00]),
        ("Castries", "Garrand/Fond Assau", [3.50, 2.75, 2.00, 5.25]),
        ("Castries", "Boguis/Marquis", [4.00, 3.25, 2.25, 6.00]),
        ("Castries", "Des Barras", [4.75, 3.75, 2.75, 7.00]),
        ("Balata/Union", "Choc/Vigie Roundabout", [1.75, 1.50, 1.25, 2.50]),
        ("Balata/Union", "Morne Dudon/Almondale", [2.50, 2.00, 1.25, 3.75]),
        ("Balata/Union", "Fewee", [2.50, 2.00, 1.25, 3.75]),
        ("Balata/Union", "Ti Morne", [2.50, 2.00, 1.25, 3.75]),
        ("Babonneau/Cabishe Community", "Balata/Union", [1.75, 1.50, 1.25, 2.50]),
        ("Babonneau/Cabishe Community", "Choc/Vigie Roundabout", [2.25, 1.75, 1.25, 3.25]),
        ("La Croix/Paix Bouche/La Guerre", "Babonneau", [1.75, 1.50, 1.25, 2.50]),
        ("La Croix/Paix Bouche/La Guerre", "Balata/Union", [2.00, 1.75, 1.25, 3.00]),
        ("La Croix/Paix Bouche/La Guerre", "Choc/Vigie Roundabout", [2.50, 2.00, 1.50, 3.75]),
        ("Plateau/Morne Citron", "Babonneau", [1.75, 1.50, 1.25, 2.50]),
        ("Plateau/Morne Citron", "Balata/Union", [2.25, 1.75, 1.25, 3.25]),
        ("Plateau/Morne Citron", "Choc/Vigie Roundabout", [2.75, 2.25, 1.50, 4.00]),
        ("Boguis/Marquis", "La Guerre/La Croix", [1.75, 1.50, 1.25, 2.50]),
        ("Boguis/Marquis", "Savannes A Haut", [3.50, 3.25, 2.75, 4.50]),
        ("Boguis/Marquis", "Babonneau", [2.25, 1.75, 1.25, 3.25]),
        ("Boguis/Marquis", "Balata/Union", [2.75, 2.25, 1.50, 4.00]),
        ("Boguis/Marquis", "Choc/Vigie Roundabout", [3.25, 2.50, 1.75, 4.75]),
        ("Garrand/Fond Assau", "Babonneau", [2.00, 1.75, 1.25, 3.00]),
        ("Garrand/Fond Assau", "Balata/Union", [2.50, 2.25, 1.75, 3.75]),
        ("Garrand/Fond Assau", "Choc/Vigie Roundabout", [3.00, 2.75, 2.00, 4.50]),
        ("Des Barras", "Garrand/La Croix", [2.25, 1.75, 1.25, 3.25]),
        ("Des Barras", "Babonneau", [2.75, 2.25, 1.50, 4.00]),
        ("Des Barras", "Balata/Union", [3.25, 2.50, 1.75, 4.75]),
        ("Des Barras", "Choc/Vigie Roundabout", [4.00, 3.25, 2.25, 6.00]),
    ],
    "1E": [
        # The first block of the 1E table has no "... to:" heading.
        # Inferred origin: Monchy (La Borne/Desrameaux -> Monchy has the same fare).
        ("Monchy", "La Borne/Desrameaux", [1.75, 1.50, 1.25, 2.50]),  # inferred
        ("Monchy", "Mongiraud/La Feuille", [1.75, 1.50, 1.25, 2.75]),  # inferred
        ("Monchy", "Bois d'Orange/Choc Bridge", [2.25, 1.75, 1.25, 3.50]),  # inferred
        ("Monchy", "Choc/Vigie Roundabout", [2.75, 2.25, 1.50, 4.25]),  # inferred
        ("La Borne/Desrameaux", "Monchy", [1.75, 1.50, 1.25, 2.75]),
        ("La Borne/Desrameaux", "Mongiraud/La Feuille", [2.00, 1.75, 1.25, 3.25]),
        ("La Borne/Desrameaux", "Bois d'Orange/Choc Bridge", [2.75, 2.25, 1.50, 4.25]),
        ("La Borne/Desrameaux", "Choc/Vigie Roundabout", [3.00, 2.25, 1.75, 4.75]),
        ("Mongiraud/La Feuille", "Bois d'Orange/Choc Bridge", [1.75, 1.50, 1.25, 2.75]),
        ("Mongiraud/La Feuille", "Choc/Vigie Roundabout", [2.00, 1.75, 1.25, 3.25]),
        ("Riviere Mitan Junction/Vieux Sucre Community", "Mongiraud/La Feuille", [1.75, 1.50, 1.25, 2.75]),
        ("Riviere Mitan Junction/Vieux Sucre Community", "Bois d'Orange/Choc Bridge", [2.00, 1.75, 1.25, 3.25]),
        ("Riviere Mitan Junction/Vieux Sucre Community", "Choc/Vigie Roundabout", [2.25, 1.75, 1.25, 3.50]),
        ("Riviere Mitan Community", "Mongiraud/La Feuille", [1.75, 1.50, 1.25, 2.75]),
        ("Riviere Mitan Community", "Bois d'Orange/Choc Bridge", [2.25, 1.75, 1.25, 3.25]),
        ("Riviere Mitan Community", "Choc/Vigie Roundabout", [2.75, 2.25, 1.50, 4.25]),
        ("Castries", "Mongiraud/La Feuille", [2.50, 2.00, 1.50, 4.00]),
        ("Castries", "Vieux Sucre Junction", [2.50, 2.00, 1.50, 4.00]),
        ("Castries", "Riviere Mitan Junction", [2.75, 2.50, 1.50, 4.00]),
        ("Castries", "Riviere Mitan Community", [3.00, 2.50, 1.50, 4.25]),
        ("Castries", "Monchy", [3.00, 2.50, 1.75, 4.75]),
        ("Castries", "La Borne/Jacawee", [3.00, 2.25, 1.75, 4.75]),
        ("Castries", "Desrameaux/Malgretoute", [3.50, 2.75, 1.75, 5.50]),
        ("Castries", "Vieux Sucre Community", [3.00, 2.50, 1.75, 4.25]),
        ("Castries", "Ti Dauphin/Desreuisseaux", [3.50, 3.75, 1.75, 5.50]),  # secondary > adult as printed
        ("Castries", "Choc Roundabout", [2.00, 1.75, 1.50, 2.75]),
        ("Castries", "Choc Bridge/Marisule/Bois d'Orange", [2.00, 1.75, 1.50, 3.25]),
        ("Castries", "Mongiraud Junction", [2.50, 2.00, 1.50, 4.00]),
    ],
}
