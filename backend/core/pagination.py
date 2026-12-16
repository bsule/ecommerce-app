from rest_framework.pagination import PageNumberPagination as DRFPagination


class PageNumberPagination(DRFPagination):
    page_size_query_param = "page_size"
    max_page_size = 48

    def get_paginated_response(self, data):
        response = super().get_paginated_response(data)
        response.data.update(
            page=self.page.number,
            page_size=self.page.paginator.per_page,
            total_pages=self.page.paginator.num_pages,
        )
        return response

    def get_paginated_response_schema(self, schema):
        response = super().get_paginated_response_schema(schema)
        fields = ["page", "page_size", "total_pages"]
        response["properties"].update({name: {"type": "integer"} for name in fields})
        response["required"].extend(fields)
        return response
