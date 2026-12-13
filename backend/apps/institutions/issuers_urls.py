from django.urls import path
from apps.institutions.views import IssuerWalletStatusView

urlpatterns = [
    path('<uuid:institution_id>/wallet/', IssuerWalletStatusView.as_view(), name='issuer_wallet_status'),
]

