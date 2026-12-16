from django.contrib.postgres.search import (
    SearchQuery,
    SearchRank,
    SearchVector,
    TrigramWordSimilarity,
)
from django.db import connections
from django.db.models import Q

CONFIG = "english"


def search_catalog(queryset, text):
    if connections[queryset.db].vendor != "postgresql":
        return queryset.filter(
            Q(name__icontains=text)
            | Q(brand__name__icontains=text)
            | Q(category__name__icontains=text)
            | Q(short_description__icontains=text)
        )

    query = SearchQuery(text, config=CONFIG, search_type="websearch")
    product_vector = (
        SearchVector("name", config=CONFIG, weight="A")
        + SearchVector("short_description", config=CONFIG, weight="B")
        + SearchVector("description", config=CONFIG, weight="C")
    )
    reference_vector = SearchVector("brand__name", config=CONFIG, weight="A") + SearchVector(
        "category__name", config=CONFIG, weight="B"
    )
    queryset = queryset.alias(product_vector=product_vector, reference_vector=reference_vector)
    matches = Q(product_vector=query) | Q(reference_vector=query) | Q(combined_vector=query)
    queryset = queryset.alias(combined_vector=product_vector + reference_vector).annotate(
        relevance=SearchRank(product_vector + reference_vector, query),
    )
    if len(list(queryset.filter(matches).order_by().values_list("pk", flat=True)[:3])) < 3:
        queryset = queryset.alias(similarity=TrigramWordSimilarity(text, "name"))
        matches |= Q(similarity__gt=0.3)
    return queryset.filter(matches)
